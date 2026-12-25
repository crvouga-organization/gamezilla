import { serialize } from 'bun:jsc';
import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { registeredRoomActorEntry } from '@platform/room-client/room-actor';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import type { ClientTransport } from '@platform/room-shared/transport';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { SpaceRoomFactory } from '@product/spaces-client/create-space-room';
import { withGameRegistry } from '@product/spaces-client/space-room-composer';
import { SpaceDeviceControlChanged } from '@product/spaces-device-shared/space-device-state';
import {
  CounterIncremented,
  CounterRoomAttr,
  Increment,
} from '@product/spaces-shared/counter';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
import { seatedSpaceModule } from '@product/spaces-shared/space-device-runtime';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import {
  SpaceMembersRoomAttr,
  SpaceSeatJoined,
} from '@product/spaces-shared/space-members-messages';

function compose(now: () => number) {
  return composeSpaceRoomModule([], { now, authority: false, random: () => 0 });
}

function connection() {
  const readers = new Set<(frame: unknown) => void>();
  const transport: ClientTransport = {
    isConnected: true,
    connect: () => {},
    destroy: () => readers.clear(),
    subscribe: (listener) => {
      readers.add(listener);
      return () => readers.delete(listener);
    },
    sendJson: () => {},
    onHandlers: () => () => {},
  };
  return {
    transport,
    deliver: (frame: unknown) => {
      for (const listener of readers) listener(frame);
    },
  };
}

function worker(registry: string, replies: unknown[] = []) {
  const entry = registeredRoomActorEntry('space-room', registry, (now, seat) =>
    seatedSpaceModule(compose(now), seat, now)
  );
  return installActorHost((name) => {
    if (name !== 'space-room') return null;
    const [client, remote] = localPorts();
    entry({
      ...remote,
      post(value) {
        const message = envelope(value);
        if (message?.kind === 'result') replies.push(message.data);
        remote.post(value);
      },
    });
    return client;
  });
}

async function openHosted(clientId = () => 'phone') {
  const { clock, timers } = createHarnessClock({ startMs: 1234 });
  const { deliver, transport } = connection();
  const module = compose(clock.now);
  let localReductions = 0;
  let ids = 0;
  const factory = new SpaceRoomFactory(clock, timers, () => String(++ids));
  const room = await factory.create({
    spaceId: 'space',
    hostsSpace: true,
    kv: new KvImplInMemory(),
    transport,
    myId: 'alice',
    clientId,
    module: withGameRegistry(
      {
        ...module,
        recoverLocalEffects: (state) =>
          CounterRoomAttr.count.from(state) > 0
            ? [
                ScheduleEffect({
                  id: 'wake',
                  at: clock.now() + 1000,
                  payload: Increment({}),
                }),
              ]
            : [],
        reduce: (state, event) => {
          localReductions++;
          return module.reduce(state, event);
        },
      },
      []
    ),
  });
  return { room, deliver, clock, localReductions: () => localReductions };
}

test.each([true, false])(
  'host commands stay optimistic and device-aware with matching worker registry %s',
  async (matching) => {
    const uninstall = worker(matching ? '[]' : '["other"]');
    const { room, deliver, clock, localReductions } = await openHosted();
    try {
      deliver({
        v: 1,
        kind: 'welcome',
        fromSeq: 0,
        lastSeq: 1,
        entries: [{ seq: 1, event: SpaceSeatJoined({ memberId: 'bob' }) }],
      });
      await room.whenReady();
      expect(localReductions()).toBe(matching ? 0 : 1);
      expect(
        SpaceMembersRoomAttr.seats.from(room.state.read())['bob']?.joinedAt
      ).toBe(new Date(clock.now()).toISOString());
      expect(
        SpaceDeviceControlAttr.controls.from(room.state.read())['alice']
          ?.clientId
      ).toBe('phone');
      const receipt = room.command(Increment({}));
      expect(receipt.error).toBeNull();
      expect(CounterRoomAttr.count.from(room.state.read())).toBe(1);
      expect(CounterRoomAttr.count.from(room.confirmed.read())).toBe(0);
      const event = CounterIncremented({});
      deliver({ v: 1, kind: 'committed', entries: [{ seq: 2, event }] });
      deliver({
        v: 1,
        kind: 'committed',
        commandId: receipt.id,
        entries: [{ seq: 3, event }],
      });
      expect(await receipt.wait()).toMatchObject({
        kind: 'committed',
        throughSeq: 3,
      });
      expect(CounterRoomAttr.count.from(room.state.read())).toBe(2);
      expect(CounterRoomAttr.count.from(room.confirmed.read())).toBe(2);
      expect(room.diagnostics.pendingIds()).toEqual([]);
      expect(localReductions()).toBe(matching ? 1 : 5);
    } finally {
      room.close();
      uninstall();
    }
  }
);

test('a committed control transfer removes the pending overlay and host wake on the old device', async () => {
  const uninstall = worker('[]');
  const { room, deliver, clock } = await openHosted();
  try {
    deliver({ v: 1, kind: 'welcome', fromSeq: 0, lastSeq: 0, entries: [] });
    await room.whenReady();
    const receipt = room.command(Increment({}));
    expect(receipt.error).toBeNull();
    await room.persistence.flush();
    expect(clock.pendingOneShotCount()).toBe(1);
    const changed = new Promise<void>((resolve) => {
      const stop = room.state.watch((state) => {
        if (
          SpaceDeviceControlAttr.controls.from(state)['alice']?.clientId ===
          'tablet'
        ) {
          stop();
          resolve();
        }
      });
    });
    deliver({
      v: 1,
      kind: 'committed',
      entries: [
        {
          seq: 1,
          event: SpaceDeviceControlChanged({
            memberId: 'alice',
            clientId: 'tablet',
            token: 'new-control',
          }),
        },
      ],
    });
    await changed;
    expect(CounterRoomAttr.count.from(room.state.read())).toBe(0);
    await room.persistence.flush();
    expect(clock.pendingOneShotCount()).toBe(0);
    expect(room.command(Increment({})).error).not.toBeNull();
    expect(room.diagnostics.pendingIds()).toHaveLength(1);
  } finally {
    room.close();
    uninstall();
  }
});

const refused = { type: ROOM_ERROR_TYPE.conflict, reason: 'stale' };

test('a refusal replays the surviving space command remotely and retains the large untouched roster', async () => {
  const replies: unknown[] = [];
  const uninstall = worker('[]', replies);
  const { room, deliver, localReductions } = await openHosted();
  try {
    const entries = Array.from({ length: 256 }, (_, i) => ({
      seq: i + 1,
      event: SpaceSeatJoined({ memberId: 'member-' + String(i) }),
    }));
    deliver({
      v: 1,
      kind: 'welcome',
      fromSeq: 0,
      lastSeq: entries.length,
      entries,
    });
    await room.whenReady();
    const roster = room.confirmed.read()[SpaceMembersRoomAttr.seats.key];
    const first = room.command(Increment({}));
    const second = room.command(Increment({}));
    deliver({
      v: 1,
      kind: 'committed',
      entries: [{ seq: 257, event: CounterIncremented({}) }],
    });
    deliver({ v: 1, kind: 'rejected', commandId: first.id, error: refused });
    expect(await first.wait()).toMatchObject({
      kind: 'refused',
      source: 'server',
    });
    if (second.id === null) throw new Error('missing second command');
    expect(room.diagnostics.pendingIds()).toEqual([second.id]);
    expect(CounterRoomAttr.count.from(room.state.read())).toBe(2);
    expect(CounterRoomAttr.count.from(room.confirmed.read())).toBe(1);
    expect(localReductions()).toBe(2);
    expect(roster).toBeDefined();
    expect(room.state.read()[SpaceMembersRoomAttr.seats.key]).toBe(roster);
    expect(room.confirmed.read()[SpaceMembersRoomAttr.seats.key]).toBe(roster);
    expect(replies).toHaveLength(3);
    const full = serialize(room.confirmed.read()).byteLength;
    expect(serialize(replies[1]).byteLength).toBeLessThan(full / 10);
    expect(serialize(replies[2]).byteLength).toBeLessThan(full / 10);
    deliver({ v: 1, kind: 'rejected', commandId: second.id, error: refused });
    await second.wait();
    expect(room.state.read()).toBe(room.confirmed.read());
  } finally {
    room.close();
    uninstall();
  }
});

test('a device change while a rebase is in flight discards the former device overlay', async () => {
  let current = 'phone';
  const uninstall = worker('[]');
  const { room, deliver } = await openHosted(() => current);
  try {
    deliver({ v: 1, kind: 'welcome', fromSeq: 0, lastSeq: 0, entries: [] });
    await room.whenReady();
    const receipt = room.command(Increment({}));
    const observed = new Promise<void>((resolve) => {
      const stop = room.confirmed.watch(() => {
        stop();
        resolve();
      });
    });
    deliver({
      v: 1,
      kind: 'committed',
      entries: [{ seq: 1, event: CounterIncremented({}) }],
    });
    current = 'tablet';
    await observed;
    expect(CounterRoomAttr.count.from(room.state.read())).toBe(1);
    expect(room.command(Increment({})).error).not.toBeNull();
    if (receipt.id === null) throw new Error('missing queued command');
    expect(room.diagnostics.pendingIds()).toEqual([receipt.id]);
  } finally {
    room.close();
    uninstall();
  }
});
