import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import {
  AnswerDinosaur,
  DinosaurMoment,
  dinosaurMeetups,
  InviteDinosaur,
  LobbyDinosaur,
  type Meetup,
} from '@product/spaces-device-shared/dinosaur-meetup';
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

function trackMeetups(transport: ClientTransport) {
  const seen: Meetup[] = [];
  transport.subscribe((raw) => {
    const frame = parseServerToClientWire(
      typeof raw === 'string' ? JSON.parse(raw) : raw
    );
    if (
      frame?.kind === ROOM_WIRE_KIND.signal &&
      DinosaurMoment.is(frame.payload)
    )
      seen.push(frame.payload.payload);
  });
  return seen;
}

function dinosaurRig() {
  const { node, clock, timers, commandId } = createDeviceNode();
  const topic = 'space:dinosaur-lobby';
  const state = () => node.services.read(topic);
  function player(identity: string) {
    const clientId = identity + '-device';
    const transport = node.createTransport({
      topic,
      module: 'space',
      identity,
      installId: clientId,
      clientId,
      apiUrl: '',
      getSessionToken: () => null,
      clock,
      timers,
      random: () => 0.5,
    });
    const seen = trackMeetups(transport);
    const control = async () =>
      SpaceDeviceControlAttr.controls.from(await state())[identity];
    return {
      seen,
      async join() {
        await transport.connect();
        await waitUntil(async () => (await control())?.clientId === clientId);
      },
      async send(command: Message) {
        const token = (await control())?.token;
        if (!token) throw new Error('No active device');
        transport.sendJson({
          v: WIRE_VERSION,
          kind: ROOM_WIRE_KIND.signal,
          id: 'signal:' + commandId(),
          ts: clock.now(),
          payload: SpaceDeviceCommand({ clientId, token, command }),
        });
      },
      close: () => transport.destroy(),
    };
  }
  const a = player('al'),
    b = player('bob'),
    c = player('cam');
  return {
    a,
    b,
    c,
    state,
    clock,
    [Symbol.dispose]() {
      a.close();
      b.close();
      c.close();
      node.dispose();
    },
  };
}

test('three room transports deliver a private invitation and the same accepted dance to both players and a spectator', async () => {
  using lobby = dinosaurRig();
  const { a, b, c } = lobby;
  await a.join();
  await b.join();
  await c.join();
  for (const member of [a, b, c])
    await member.send(LobbyDinosaur({ ready: true }));
  const before = await lobby.state();
  await a.send(InviteDinosaur({ to: 'bob', activity: 'dance' }));
  await waitUntil(async () => {
    await lobby.state();
    return b.seen.length === 1;
  });
  const invitation = b.seen[0];
  if (!invitation) throw new Error('Missing invitation');
  expect(invitation.from).toBe('al');
  expect(invitation.phase).toBe('asked');
  expect(a.seen).toEqual(b.seen);
  expect(c.seen).toEqual([]);
  await b.send(AnswerDinosaur({ request: invitation.request, accept: true }));
  await waitUntil(async () => {
    await lobby.state();
    return c.seen.length === 1;
  });
  expect(c.seen[0]).toEqual({ ...invitation, phase: 'playing' });
  expect(a.seen[1]).toEqual(c.seen[0]);
  expect(b.seen[1]).toEqual(c.seen[0]);
  expect(await lobby.state()).toEqual(before);
});

test('only available lobby players approach, take a break and stop when one leaves', async () => {
  using lobby = dinosaurRig();
  const { a, b, c, clock } = lobby;
  for (const member of [a, b, c]) {
    await member.join();
    await member.send(LobbyDinosaur({ ready: true }));
  }
  await b.send(LobbyDinosaur({ ready: false }));
  await lobby.state();
  clock.advance(3000);
  await waitUntil(async () => {
    await lobby.state();
    return a.seen.length === 1;
  });
  expect(a.seen).toEqual(c.seen);
  expect(a.seen[0]?.phase).toBe('ambient');
  expect(b.seen).toEqual([]);
  expect([a.seen[0]?.from, a.seen[0]?.to].sort()).toEqual(['al', 'cam']);
  clock.advance(20000);
  expect(a.seen).toHaveLength(1);
  clock.advance(14000);
  await waitUntil(async () => {
    await lobby.state();
    return a.seen.length === 2;
  });
  expect(a.seen).toEqual(c.seen);
  expect(a.seen[0]?.from).toBe(a.seen[1]?.to);
  c.close();
  await waitUntil(async () => {
    await lobby.state();
    return a.seen.at(-1)?.phase === 'ended';
  });
  clock.advance(180000);
  expect(a.seen).toHaveLength(3);
  expect(b.seen).toEqual([]);
});

test('ambient greetings rotate through all available pairs and sleep until the next encounter', () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const roster = ['a', 'b', 'c', 'd'].map((id) => ({ id, clientId: id }));
  const pairs = new Set<string>();
  const relay = dinosaurMeetups({
    clock,
    timers,
    broadcast(payload) {
      if (!DinosaurMoment.is(payload)) return;
      const { from, to, repeat } = payload.payload;
      expect(from).not.toBe(to);
      expect(repeat).toBe(0);
      pairs.add(from + to);
    },
  });
  relay.presence(roster);
  for (const { id } of roster) relay.handle(id, LobbyDinosaur({ ready: true }));
  clock.advance(3000);
  expect(clock.nextDueAt()).toBeGreaterThan(30000);
  for (let i = 1; i < 12; i++) clock.advance(65000);
  expect(pairs.size).toBe(12);
  relay.presence(roster.slice(0, 1));
  expect(clock.nextDueAt()).toBeNull();
  relay.dispose();
});
