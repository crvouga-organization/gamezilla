import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { OFFLINE_STATUS } from '@platform/room-client/room-client';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import type { ClientTransport } from '@platform/room-shared/transport';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { SpaceRoomFactory } from '@product/spaces-client/create-space-room';
import {
  prepareSpaceDeviceCommand,
  spaceDeviceCanControl,
} from '@product/spaces-client/space-device-command';
import {
  SpaceDeviceControlChanged,
  SpaceDeviceRosterChanged,
} from '@product/spaces-device-shared/space-device-state';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import { CounterRoomAttr, Increment } from '@product/spaces-shared/counter';
import {
  ReleaseSpaceDevice,
  SpaceDeviceCommand,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { createEffect, createRoot, createSignal, flush } from 'solid-js';

async function device(
  clientId: string,
  seeded = true,
  currentDevice = () => clientId
) {
  const time = createHarnessClock();
  const kv = new KvImplInMemory();
  const keys = keyValueRoomClientKeywords('space', clientId);
  const storage = new KeyValueClientRoomStorage(kv, keys.committed, keys.queue);
  if (seeded)
    await storage.appendCommitted([
      {
        seq: 1,
        event: SpaceDeviceRosterChanged({
          roster: [
            { id: 'alice', clientId: 'phone' },
            { id: 'alice', clientId: 'laptop' },
          ],
        }),
      },
      {
        seq: 2,
        event: SpaceDeviceControlChanged({
          memberId: 'alice',
          clientId: 'phone',
          token: 'first',
        }),
      },
    ]);
  const transport: ClientTransport = {
    isConnected: false,
    connect: () => {},
    sendJson: () => {},
    subscribe: () => () => {},
    onHandlers: () => () => {},
    destroy: () => {},
  };
  let ids = 0;
  const module = createSpaceModule(assertRoomModuleName('space'), [], {
    now: time.clock.now,
    random: () => 0,
    authority: false,
  });
  const factory = new SpaceRoomFactory(
    time.clock,
    time.timers,
    () => `id-${String(++ids)}`
  );
  const room = await factory.create({
    spaceId: 'space',
    module,
    kv,
    myId: 'alice',
    hostsSpace: true,
    transport,
    clientId: currentDevice,
  });
  return { room, storage, module };
}

test('an offline follower cannot change the board or queue a takeover', async () => {
  const { room, storage } = await device('laptop');
  try {
    expect(room.command(Increment({})).id).toBeNull();
    expect(
      room.command(
        UseSpaceDevice({ clientId: 'laptop', expectedToken: 'first' })
      ).id
    ).toBeNull();
    expect(CounterRoomAttr.count.from(room.state.read())).toBe(0);
    await room.persistence.flush();
    expect(await storage.loadQueued()).toEqual([]);
  } finally {
    room.close();
  }
});

test('offline controlling work retains its old token after the device later regains control', async () => {
  const { room, storage, module } = await device('phone');
  try {
    expect(room.command(Increment({})).id).not.toBeNull();
    expect(CounterRoomAttr.count.from(room.state.read())).toBe(1);
    await room.persistence.flush();
    const queued = (await storage.loadQueued())[0];
    if (queued === undefined) throw new Error('missing queued command');
    expect(SpaceDeviceCommand.is(queued.payload)).toBe(true);
    const latest = module.reduce(
      room.state.read(),
      SpaceDeviceControlChanged({
        memberId: 'alice',
        clientId: 'phone',
        token: 'third',
      })
    );
    const result = module.decide(
      latest,
      { ...queued, clientId: 'phone' },
      'alice'
    );
    expect(result.ok).toBe(false);
    expect(CounterRoomAttr.count.from(latest)).toBe(1);
  } finally {
    room.close();
  }
});

test('a game changed before its first connection is adopted only by its first controlling device', async () => {
  const { room, storage } = await device('phone', false);
  try {
    expect(room.command(Increment({})).id).not.toBeNull();
    await room.persistence.flush();
    const queued = (await storage.loadQueued())[0];
    if (!queued) throw new Error('missing offline change');
    const server = createSpaceModule(assertRoomModuleName('space'), [], {
      now: () => 0,
      random: () => 0,
      authority: true,
    });
    let state = server.initial();
    const payload = server.connections.presenceCommand?.(
      state,
      ['alice'],
      [{ id: 'alice', clientId: 'phone' }]
    );
    if (!payload) throw new Error('missing initial presence');
    const presence = server.decide(
      state,
      { id: 'server-presence', ts: 0, payload },
      ROOM_PRESENCE_IDENTITY
    );
    if (!presence.ok) throw new Error('presence refused');
    for (const event of presence.events) state = server.reduce(state, event);
    const accepted = server.decide(
      state,
      { ...queued, clientId: 'phone' },
      'alice'
    );
    expect(accepted.ok).toBe(true);
    if (accepted.ok)
      for (const event of accepted.events) state = server.reduce(state, event);
    expect(CounterRoomAttr.count.from(state)).toBe(1);
    const changed = server.reduce(
      state,
      SpaceDeviceControlChanged({
        memberId: 'alice',
        clientId: 'phone',
        token: 'after-handoff',
      })
    );
    expect(
      server.decide(changed, { ...queued, clientId: 'phone' }, 'alice').ok
    ).toBe(false);
  } finally {
    room.close();
  }
});

test('an open room checks the current device on each command without replaying work on change', async () => {
  const [currentDevice, setDevice] = createSignal('away:phone');
  const { room, storage } = await device('phone', true, currentDevice);
  const [request, setRequest] = createSignal(0);
  const accepted: boolean[] = [];
  const dispose = createRoot((dispose) => {
    createEffect(request, () => {
      accepted.push(room.command(Increment({})).id !== null);
    });
    return dispose;
  });
  try {
    flush();
    expect(accepted).toEqual([false]);
    setDevice('phone');
    flush();
    expect(accepted).toEqual([false]);
    setRequest(1);
    flush();
    expect(accepted).toEqual([false, true]);
    setDevice('away:phone');
    flush();
    setRequest(2);
    flush();
    expect(accepted).toEqual([false, true, false]);
    expect(CounterRoomAttr.count.from(room.state.read())).toBe(1);
    await room.persistence.flush();
    expect(await storage.loadQueued()).toHaveLength(1);
  } finally {
    dispose();
    room.close();
  }
});

test('ReleaseSpaceDevice is sent unwrapped when online and dropped when offline', () => {
  const payload = ReleaseSpaceDevice({
    clientId: 'phone',
    expectedToken: 'first',
  });
  expect(
    prepareSpaceDeviceCommand({}, payload, {
      memberId: 'alice',
      clientId: 'phone',
      status: { ...OFFLINE_STATUS, isConnected: true, isSynced: true },
    })
  ).toEqual(payload);
  expect(
    prepareSpaceDeviceCommand({}, payload, {
      memberId: 'alice',
      clientId: 'phone',
      status: OFFLINE_STATUS,
    })
  ).toBeNull();
});

test('a local room opened with a lobby preview prefix stays controllable once viewed', async () => {
  const [currentDevice, setDevice] = createSignal('lobby:phone');
  const { room } = await device('phone', false, currentDevice);
  try {
    expect(isViewingSpaceClient('')).toBe(false);
    expect(spaceDeviceCanControl(room.state.read(), 'alice', 'phone')).toBe(
      true
    );
    setDevice('phone');
    flush();
    expect(room.command(Increment({})).id).not.toBeNull();
    expect(CounterRoomAttr.count.from(room.state.read())).toBe(1);
  } finally {
    room.close();
  }
});
