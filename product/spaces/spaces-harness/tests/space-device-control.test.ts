import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import { answerOfRoomCommand } from '@product/spaces-harness/room-command-probe';
import { CounterRoomAttr, Increment } from '@product/spaces-shared/counter';
import {
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';

function createDeviceNode() {
  const { clock, timers } = createHarnessClock({ startMs: 100 });
  let ids = 0;
  const node = createInProcessRoomNode(
    {
      clock,
      timers,
      seed: 1n,
      random: () => 0.5,
      createId: () => `device-${++ids}`,
    },
    {
      games: [],
      gateway: {
        roomGrants: async () => [
          PERMISSION.spacesParticipate,
          PERMISSION.spacesSelectGame,
          PERMISSION.spacesRunRoom,
        ],
      },
    }
  );
  return { node, clock, timers, commandId: () => `command-${++ids}` };
}

async function waitUntil(holds: () => Promise<boolean>): Promise<void> {
  for (let turn = 0; turn < 100; turn++) if (await holds()) return;
  throw new Error('the room never reached the expected state');
}

async function deviceRig() {
  const { node, clock, timers, commandId } = createDeviceNode();
  const devices = ['phone', 'tablet', 'computer'].map((clientId) =>
    node.createTransport({
      topic: 'space:device-control',
      module: 'space',
      identity: 'alice',
      installId: clientId,
      clientId,
      apiUrl: '',
      getSessionToken: () => null,
      clock,
      timers,
      random: () => 0.5,
    })
  );
  const [phone, tablet, computer] = devices;
  if (!phone || !tablet || !computer) throw new Error('missing test device');
  for (const [index, device] of devices.entries()) {
    await device.connect();
    for (let turn = 0; turn < 100; turn++) {
      const state = await node.services.read('space:device-control');
      if (SpaceDeviceControlAttr.roster.from(state).length === index + 1) break;
      if (turn === 99)
        throw new Error('connected device never reached the roster');
    }
  }
  const state = () => node.services.read('space:device-control');
  const control = async () => {
    const value = SpaceDeviceControlAttr.controls.from(await state())['alice'];
    if (value === undefined) throw new Error('no controlling device');
    return value;
  };
  const send = (transport: typeof phone, payload: Message) =>
    answerOfRoomCommand(node, {
      spaceId: 'device-control',
      identity: 'alice',
      installId: 'test',
      transport,
      payload,
      commandId: commandId(),
      nowMs: clock.now(),
      clock,
      timers,
    });
  return {
    phone,
    tablet,
    computer,
    state,
    control,
    send,
    [Symbol.dispose]() {
      for (const device of devices) device.destroy();
      node.dispose();
    },
  };
}

test('connected mirrors do not steal control; a disconnected controller remains until an explicit handoff', async () => {
  using rig = await deviceRig();
  const original = await rig.control();
  expect(original.clientId).toBe('phone');
  rig.phone.destroy();
  expect(await rig.control()).toEqual(original);
  expect(
    await rig.send(
      rig.tablet,
      UseSpaceDevice({ clientId: 'tablet', expectedToken: original.token })
    )
  ).toEqual({ kind: 'committed' });
  expect((await rig.control()).clientId).toBe('tablet');
  expect(CounterRoomAttr.count.from(await rig.state())).toBe(0);
});

test('simultaneous transport handoffs based on the same token have exactly one winner', async () => {
  using rig = await deviceRig();
  const original = await rig.control();
  const answers = await Promise.all([
    rig.send(
      rig.tablet,
      UseSpaceDevice({ clientId: 'tablet', expectedToken: original.token })
    ),
    rig.send(
      rig.computer,
      UseSpaceDevice({ clientId: 'computer', expectedToken: original.token })
    ),
  ]);
  expect(answers.map((answer) => answer.kind).sort()).toEqual([
    'committed',
    'rejected',
  ]);
  const winningIndex = answers.findIndex(
    (answer) => answer.kind === 'committed'
  );
  expect((await rig.control()).clientId).toBe(
    winningIndex === 0 ? 'tablet' : 'computer'
  );
  expect(CounterRoomAttr.count.from(await rig.state())).toBe(0);
});

test('delayed commands remain fenced after the old device reclaims control', async () => {
  using rig = await deviceRig();
  const original = await rig.control();
  const delayed = SpaceDeviceCommand({
    clientId: 'phone',
    token: original.token,
    command: Increment({}),
  });
  expect(await rig.send(rig.phone, delayed)).toEqual({ kind: 'committed' });
  expect(CounterRoomAttr.count.from(await rig.state())).toBe(1);
  expect(
    await rig.send(
      rig.tablet,
      UseSpaceDevice({ clientId: 'tablet', expectedToken: original.token })
    )
  ).toEqual({ kind: 'committed' });
  expect((await rig.send(rig.phone, delayed)).kind).toBe('rejected');
  const tablet = await rig.control();
  expect(
    await rig.send(
      rig.phone,
      UseSpaceDevice({ clientId: 'phone', expectedToken: tablet.token })
    )
  ).toEqual({ kind: 'committed' });
  expect((await rig.send(rig.phone, delayed)).kind).toBe('rejected');
  expect(CounterRoomAttr.count.from(await rig.state())).toBe(1);
  const reclaimed = await rig.control();
  expect(
    await rig.send(
      rig.phone,
      SpaceDeviceCommand({
        clientId: 'phone',
        token: reclaimed.token,
        command: Increment({}),
      })
    )
  ).toEqual({ kind: 'committed' });
  expect(CounterRoomAttr.count.from(await rig.state())).toBe(2);
});

test('a mirror cannot forge the controller identity or send an unwrapped shared command', async () => {
  using rig = await deviceRig();
  const control = await rig.control();
  for (const payload of [
    Increment({}),
    SpaceDeviceCommand({
      clientId: 'phone',
      token: control.token,
      command: Increment({}),
    }),
    SpaceDeviceCommand({
      clientId: 'tablet',
      token: control.token,
      command: Increment({}),
    }),
  ])
    expect((await rig.send(rig.tablet, payload)).kind).toBe('rejected');
  expect(CounterRoomAttr.count.from(await rig.state())).toBe(0);
});

test.each([
  ['after the room heard they left', true],
  ['while the room is still hearing they left', false],
])(
  'a person who rejoins from the same tab %s controls the space again',
  async (_when, waits) => {
    const { node, clock, timers } = createDeviceNode();
    const topic = 'space:device-control';
    const open = async () => {
      const tab = node.createTransport({
        topic,
        module: 'space',
        identity: 'alice',
        installId: 'phone',
        clientId: 'phone',
        apiUrl: '',
        getSessionToken: () => null,
        clock,
        timers,
        random: () => 0.5,
      });
      await tab.connect();
      return tab;
    };
    const controller = async () =>
      SpaceDeviceControlAttr.controls.from(await node.services.read(topic))[
        'alice'
      ]?.clientId;
    const membership = (change: 'joined' | 'left', revision: number) =>
      ApplySpaceMembership({ memberId: 'alice', change, revision });

    await node.services.send(topic, 'join', membership('joined', 1));
    const first = await open();
    await waitUntil(async () => (await controller()) === 'phone');
    const left = node.services.sendAndDisconnect(
      topic,
      'leave',
      membership('left', 2),
      'alice'
    );
    first.destroy();
    if (waits) {
      await left;
      expect(await controller()).toBeUndefined();
    }
    const again = await open();
    await left;
    if (!waits) await again.connect();
    await node.services.send(topic, 'rejoin', membership('joined', 2));
    await waitUntil(async () => (await controller()) === 'phone');
    expect(await controller()).toBe('phone');
    again.destroy();
    node.dispose();
  }
);
