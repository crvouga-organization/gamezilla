import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Clock } from '@platform/clock-shared/types';
import { assertProperty } from '@platform/property-shared/assert-property';
import { createDurableObjectAdapter } from '@platform/room-adapter-durable-object-server/adapter';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import {
  gameRoomModule,
  Move,
  readMatchStatus,
  readPlayerToMove,
  readWinner,
  StartMatch,
} from '@platform/room-harness/game-room';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type {
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import fc from 'fast-check';
import { AlarmKv } from './alarm-kv';
import { fakeHibernatableSocket } from './fake-socket';

const TOPIC = 'game-room:timed';
const START_MS = 1_700_000_000_000;

function playerSocket(person: string): WebSocket {
  return fakeHibernatableSocket({
    connId: `conn-${person}`,
    identityRaw: person,
    clientId: `client-${person}`,
    moduleName: gameRoomModule.name,
    topic: TOPIC,
    traceparent: null,
    grants: [],
  });
}

const ALARMS_AT_MOST = 1_000;

function roomObjectOn(
  kv: AlarmKv,
  clock: Clock,
  sockets: readonly WebSocket[]
) {
  let ids = 0;
  const RoomObject = createDurableObjectAdapter({
    modules: [gameRoomModule],
    clock,
    createId: () => `id-${String((ids += 1))}`,
    telemetry: () => ({ flushWith: () => undefined }),
    serviceIdentity: ROOM_SERVICE_IDENTITY,
  });
  const state: DurableObjectInstanceState = {
    storage: kv,
    acceptWebSocket: () => undefined,
    getWebSockets: () => [...sockets],
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: () => undefined,
  };
  return () => new RoomObject(state, {});
}

async function logOn(kv: AlarmKv) {
  const storage = new DurableObjectRoomStorage(kv, gameRoomModule.name);
  return await storage.loadEventsAfter(TOPIC, 0);
}

function timedMatch() {
  const kv = new AlarmKv();
  const { clock } = createHarnessClock({ startMs: START_MS });
  const sockets = {
    white: playerSocket('white'),
    black: playerSocket('black'),
  };
  let commands = 0;
  const wake = roomObjectOn(kv, clock, Object.values(sockets));
  let room = wake();
  const send = async (player: 'white' | 'black', payload: RoomCommandPayload) =>
    room.webSocketMessage?.(
      sockets[player],
      JSON.stringify({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.command,
        id: `cmd-${String((commands += 1))}`,
        ts: clock.now(),
        payload,
      })
    );
  const pass = async (ms: number): Promise<number> => {
    const until = clock.now() + ms;
    for (let rings = 0; rings < ALARMS_AT_MOST; rings += 1) {
      if (kv.alarm === null || kv.alarm > until) {
        clock.advance(until - clock.now());
        return rings;
      }
      clock.advance(Math.max(0, kv.alarm - clock.now()));
      kv.alarm = null;
      await room.alarm?.();
    }
    throw new Error('the alarm of this room never stops ringing');
  };
  const saved = async (): Promise<RoomState> =>
    (await logOn(kv)).reduce(
      (current, entry) => gameRoomModule.reduce(current, entry.event),
      gameRoomModule.initial()
    );
  return {
    kv,
    clock,
    send,
    pass,
    log: () => logOn(kv),
    saved,
    restart: () => {
      room = wake();
    },
  };
}

test('a move of a timed match stores one row, and the alarm rings about once per remaining clock', async () => {
  const match = timedMatch();
  await match.send('white', StartMatch({ whiteMs: 600_000, blackMs: 600_000 }));
  await match.pass(1_000);
  match.kv.rowsWritten = 0;
  let rings = 0;
  for (let ply = 0; ply < 80; ply += 1) {
    await match.send(ply % 2 === 0 ? 'white' : 'black', Move({}));
    rings += await match.pass(10_000);
  }
  expect(readMatchStatus(await match.saved())).toBe('playing');
  expect(rings).toBeLessThanOrEqual(2);
  expect(match.kv.rowsWritten).toBe(80 + rings);
});

test('nothing about a running clock is stored beside the moves', async () => {
  const match = timedMatch();
  await match.send('white', StartMatch({ whiteMs: 60_000, blackMs: 60_000 }));
  const before = [...match.kv.values.keys()];
  await match.send('white', Move({}));
  const added = [...match.kv.values.keys()].filter(
    (key) => !before.includes(key)
  );
  expect(added).toEqual([]);
  expect(await match.log()).toHaveLength(2);
});

// regression: a-timeout-whose-save-failed-waits-for-a-player
test('a timeout whose save was interrupted ends the match a second later, with nobody returning', async () => {
  const match = timedMatch();
  await match.send('white', StartMatch({ whiteMs: 4_000, blackMs: 4_000 }));
  match.kv.interruptAfterEventWrite = true;
  await match.pass(4_000);
  expect(readMatchStatus(await match.saved())).toBe('playing');
  await match.pass(1_000);
  expect(readMatchStatus(await match.saved())).toBe('over');
  expect(readWinner(await match.saved())).toBe('black');
});

test('a match whose object restarts at any moment ends at the same time as its clock says', async () => {
  await assertProperty(
    'a restarted match keeps its deadline',
    fc.asyncProperty(
      fc.array(
        fc.record({
          think: fc.integer({ min: 0, max: 3_000 }),
          restart: fc.boolean(),
        }),
        { maxLength: 12 }
      ),
      fc.boolean(),
      async (turns, restartAtTheEnd) => {
        const match = timedMatch();
        const left = { white: 8_000, black: 8_000 };
        await match.send(
          'white',
          StartMatch({ whiteMs: left.white, blackMs: left.black })
        );
        let toMove: 'white' | 'black' = 'white';
        let turnStartedAt = match.clock.now();
        for (const { think, restart } of turns) {
          if (think >= left[toMove]) break;
          await match.pass(think);
          if (restart) match.restart();
          await match.send(toMove, Move({}));
          left[toMove] -= think;
          toMove = toMove === 'white' ? 'black' : 'white';
          turnStartedAt = match.clock.now();
        }
        expect(readPlayerToMove(await match.saved())).toBe(toMove);
        if (restartAtTheEnd) match.restart();
        await match.pass(20_000);
        const over = (await match.log()).at(-1);
        expect(readMatchStatus(await match.saved())).toBe('over');
        expect(readWinner(await match.saved())).toBe(
          toMove === 'white' ? 'black' : 'white'
        );
        expect(over?.ts).toBe(turnStartedAt + left[toMove]);
      }
    )
  );
});
