import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { committedRoomActorEntry } from '@platform/room-client/room-actor';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import type { ClientTransport } from '@platform/room-shared/transport';
import { SpaceRoomFactory } from '@product/spaces-client/create-space-room';
import { withGameRegistry } from '@product/spaces-client/space-room-composer';
import { SpaceDeviceControlChanged } from '@product/spaces-device-shared/space-device-state';
import {
  CounterIncremented,
  CounterRoomAttr,
  Increment,
} from '@product/spaces-shared/counter';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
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

function worker(registry: string) {
  const entry = committedRoomActorEntry('space-room', registry, (now) => ({
    ...compose(now),
    decide: () => {
      throw new Error('device permissions must stay local');
    },
  }));
  return installActorHost((name) => {
    if (name !== 'space-room') return null;
    const [client, remote] = localPorts();
    entry(remote);
    return client;
  });
}

async function openHosted() {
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
    clientId: () => 'phone',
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
      expect(localReductions()).toBe(matching ? 2 : 5);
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
