import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import {
  LocalDecisionRequired,
  registeredRoomActorEntry,
} from '@platform/room-client/room-actor';
import { RoomClient } from '@platform/room-client/room-client';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import {
  CancelScheduleEffect,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import { defineRoom } from '@platform/room-shared/module';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  ROOM_ERROR_TYPE,
  type RoomEffect,
  type RoomEvent,
  type RoomState,
} from '@platform/room-shared/types';
import { validProjection, validWork } from '../src/room-client-protocol';

const key = asKeyword('test/count');
const tick = { type: asKeyword('test/tick'), payload: null };

function counter(reduce: () => void, decide: () => void) {
  return defineRoom<RoomState, RoomEvent, RoomEvent, string>({
    name: 'counter',
    initial: () => ({ [key]: 0 }),
    decide(state, command) {
      decide();
      return {
        ok: true,
        events: [tick],
        effects: [
          ScheduleEffect({
            id: command.id,
            at: Number(state[key]) + 10,
            payload: tick,
          }),
        ],
      };
    },
    reduce(state) {
      reduce();
      return { ...state, [key]: Number(state[key]) + 1 };
    },
  });
}

type Scenario = 'normal' | 'stale' | 'invalid' | 'local';
function worker(scenario: Scenario, requests: unknown[]) {
  const entry = registeredRoomActorEntry('counter', 'registry', () =>
    counter(
      () => {},
      () => {
        if (scenario === 'local')
          throw new LocalDecisionRequired('decision needs local random');
      }
    )
  );
  return installActorHost(() => {
    const [caller, remote] = localPorts();
    entry({
      ...remote,
      post(value) {
        const reply = envelope(value);
        if (
          reply?.kind === 'result' &&
          validProjection(reply.data) &&
          reply.data.appended > 0
        ) {
          if (scenario === 'stale') reply.data.baseSeq++;
          if (scenario === 'invalid')
            reply.data.committed.push([[key, 'missing'], 42]);
        }
        remote.post(value);
      },
    });
    return {
      ...caller,
      post(value) {
        const work = envelope(value)?.data;
        if (validWork(work)) requests.push(work.queue);
        caller.post(value);
      },
    };
  });
}

function connection() {
  const readers = new Set<(value: unknown) => void>();
  const transport: ClientTransport = {
    isConnected: true,
    connect: () => {},
    destroy: () => {},
    sendJson: () => {},
    subscribe(read) {
      readers.add(read);
      return () => readers.delete(read);
    },
    onHandlers: () => () => {},
  };
  const send = (frame: unknown) => {
    for (const listener of readers) listener(frame);
  };
  return { transport, send };
}

async function rig(scenario: Scenario) {
  const time = createHarnessClock();
  const requests: unknown[] = [];
  const uninstall = worker(scenario, requests);
  const keys = keyValueRoomClientKeywords('counter');
  const storage = new KeyValueClientRoomStorage(
    new KvImplInMemory(),
    keys.committed,
    keys.queue
  );
  const effects: RoomEffect[] = [];
  const { transport, send } = connection();
  const local = { reductions: 0, decisions: 0 };
  let next = 0;
  const room = await RoomClient.open({
    ...time,
    stateActor: {
      name: 'counter',
      registry: 'registry',
      seat: () => ({ host: true, clientId: null }),
    },
    topic: 'counter',
    identity: 'alice',
    storage,
    createId: () => String(++next),
    module: counter(
      () => {
        local.reductions++;
      },
      () => {
        local.decisions++;
      }
    ),
    effectHandlers: [
      {
        apply(effect) {
          effects.push(effect);
          return true;
        },
      },
    ],
    transport,
  });
  send({ v: 1, kind: 'welcome', fromSeq: 0, lastSeq: 0, entries: [] });
  await room.whenReady();
  return {
    requests,
    effects,
    local,
    storage,
    room,
    send,
    close() {
      room.close();
      uninstall();
    },
  };
}

function advance({ room, send }: Awaited<ReturnType<typeof rig>>, seq: number) {
  return new Promise<void>((resolve) => {
    const stop = room.confirmed.watch(() => {
      stop();
      resolve();
    });
    send({ v: 1, kind: 'committed', entries: [{ seq, event: tick }] });
  });
}

test('the worker replays pending commands by id and only the client cancels and refreshes effects', async () => {
  const session = await rig('normal');
  const { room, requests, effects, local, send } = session;
  try {
    const receipt = room.command(tick);
    await advance(session, 1);
    await advance(session, 2);
    const displayed = room.state.read();
    expect(displayed[key]).toBe(3);
    expect(requests[2]).toEqual([receipt.id]);
    send({
      v: 1,
      kind: 'committed',
      commandId: receipt.id,
      entries: [{ seq: 3, event: tick }],
    });
    expect(await receipt.wait()).toMatchObject({
      kind: 'committed',
      throughSeq: 3,
    });
    expect(room.state.read()).toBe(displayed);
    expect(local).toEqual({ reductions: 1, decisions: 1 });
    expect(
      effects.map((e) =>
        ScheduleEffect.is(e) ? e.payload.at : CancelScheduleEffect.is(e)
      )
    ).toEqual([10, true, 11, true, 12, true]);
    await room.persistence.flush();
    expect(await session.storage.loadQueued()).toEqual([]);
  } finally {
    session.close();
  }
});

test.each(['invalid', 'stale'] as const)(
  '%s replies fall back before any history or queue publication',
  async (scenario) => {
    const session = await rig(scenario);
    const { room, send, local, storage } = session;
    try {
      const receipt = room.command(tick);
      send({ v: 1, kind: 'committed', entries: [{ seq: 1, event: tick }] });
      send({
        v: 1,
        kind: 'rejected',
        commandId: receipt.id,
        error: { type: ROOM_ERROR_TYPE.rateLimited },
      });
      expect(await receipt.wait()).toMatchObject({
        kind: 'refused',
        source: 'server',
      });
      expect(room.state.read()[key]).toBe(1);
      expect(local.reductions).toBe(3);
      await room.persistence.flush();
      expect((await storage.loadCommitted()).entries).toHaveLength(1);
      expect(await storage.loadQueued()).toEqual([]);
    } finally {
      session.close();
    }
  }
);

test('a local-only decision retains remote commits and invalidation clears all pending effects', async () => {
  const session = await rig('local');
  const { room, send, local, effects } = session;
  try {
    const receipt = room.command(tick);
    await advance(session, 1);
    expect(room.state.read()[key]).toBe(2);
    expect(local).toEqual({ reductions: 2, decisions: 2 });
    send({
      v: 1,
      kind: 'committed',
      entries: [{ seq: 2, event: RoomCacheInvalidated({}) }],
    });
    expect(await receipt.wait()).toEqual({
      kind: 'unknown',
      reason: 'invalidated',
    });
    expect(room.state.read()[key]).toBe(0);
    expect(effects.at(-1)?.type).toBe(CancelScheduleEffect.type);
    send({
      v: 1,
      kind: 'welcome',
      fromSeq: 0,
      lastSeq: 1,
      entries: [{ seq: 1, event: tick }],
    });
    await room.whenReady();
    expect(room.state.read()[key]).toBe(1);
    expect(local.reductions).toBe(2);
  } finally {
    session.close();
  }
});
