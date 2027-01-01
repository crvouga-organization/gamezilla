import { expect, test } from 'bun:test';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import { RoomServer } from '@platform/room-server/room-server';
import type {
  CommandDedupOutcome,
  RoomStorage,
} from '@platform/room-shared/server-core-storage';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { LogEntry } from '@platform/room-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { readyOpponentPools } from '@product/game-matchmaking-search-shared/ready-opponent-pools';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import {
  MATCH_GAME_KEY,
  matchRoomGame,
  matchRoomModule,
  matchRoomTopic,
  SeedMatchRoom,
} from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  readMatchSeatControls,
  SeatControlChanged,
} from '@product/game-matchmaking-shared/simulation-execution';
import { readOpeningSeatControls } from '@product/game-matchmaking-shared/standalone-seat-controls';
import {
  GAMES,
  NOW_MS,
  openRoomDb,
  recordingRooms,
  registryFor,
  search,
} from './opponent-search-fixture';

type SentRecord = {
  readonly topic: string;
  readonly type: string;
  readonly payload: unknown;
  readonly options: unknown;
};

async function seedStandaloneOpening(db: SqlClient, tokenHash: string) {
  await db.run(sql`INSERT INTO chess_multiplayer_device_control
    (id, owner_id, client_id, token_hash, epoch)
    VALUES ('alice', 'alice', 'alice-tab', ${tokenHash}, 2)`);
  await db.transaction((tx) =>
    createMultiplayerGame(
      tx,
      {
        id: 'standalone-game',
        whiteId: 'alice',
        blackId: 'bob',
        timeControl: '5+0',
        rematchOf: null,
        nowMs: NOW_MS,
        createId: () => 'gen-1',
      },
      GAMES
    )
  );
}

test('readyOpponentPools keeps live standalone searches, expires lapsed standalone leases, and expires stopped space searches', async () => {
  const db = await openRoomDb();
  try {
    await search(db, 'alice', NOW_MS);
    await search(db, 'bob', NOW_MS);
    await db.run(
      sql`UPDATE chess_opponent_searches SET space_id = NULL WHERE owner_id = 'alice'`
    );
    await db.run(
      sql`UPDATE spaces SET stopped_at = ${new Date(NOW_MS).toISOString()} WHERE id = 'bob'`
    );
    const ended: string[] = [];
    const ready = await db.transaction((tx) =>
      readyOpponentPools(tx, [2], NOW_MS, ended)
    );
    expect(ready.size).toBe(0);
    expect(ended).toEqual(['bob']);
    expect(
      await db.query(
        sql<{
          readonly owner_id: string;
          readonly standing: string;
        }>`SELECT owner_id, standing FROM chess_opponent_searches ORDER BY owner_id`
      )
    ).toEqual([
      { owner_id: 'alice', standing: 'waiting' },
      { owner_id: 'bob', standing: 'ended' },
    ]);
    const lapsedEnded: string[] = [];
    await db.transaction((tx) =>
      readyOpponentPools(tx, [2], NOW_MS + 30_000, lapsedEnded)
    );
    expect(lapsedEnded).toEqual(['alice']);
  } finally {
    await db.disconnect();
  }
});

function seatControlRecorder() {
  const sent: SentRecord[] = [];
  const registry = registryFor({
    ...recordingRooms([]),
    send: async (topic, _id, message, options) => {
      sent.push({
        topic,
        type: message.type,
        payload: message.payload,
        options,
      });
      return options?.mayBegin === true
        ? { ok: true, isFirst: true, state: {} }
        : { ok: true, state: {} };
    },
  });
  let nextId = 0;
  const createId = () => `gen-open-${++nextId}`;
  return { sent, registry, createId };
}

function expectInitialControl(sent: readonly SentRecord[], tokenHash: string) {
  const seeded = sent.filter((call) => call.type === SeedMatchRoom.type);
  expect(seeded).toHaveLength(1);
  expect(seeded[0]).toMatchObject({
    topic: matchRoomTopic('standalone-game'),
    type: SeedMatchRoom.type,
    payload: {
      game: { id: 'standalone-game', revision: 0, outcome: 'ongoing' },
      controls: [
        {
          ownerId: 'alice',
          clientId: 'alice-tab',
          tokenHash,
          epoch: 2,
        },
      ],
    },
    options: { isLast: false, mayBegin: true },
  });
  expect(sent.filter((call) => call.type === SeatControlChanged.type)).toEqual(
    []
  );
}

test('tellMatchRoom seeds seat controls on opening and pass-on fans out SeatControlChanged', async () => {
  const db = await openRoomDb();
  try {
    const tokenHash = await hashControlToken('tok-alice');
    await seedStandaloneOpening(db, tokenHash);
    const { sent, registry, createId } = seatControlRecorder();
    await drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId,
      registry,
    });
    expect(sent).toHaveLength(1);
    expectInitialControl(sent, tokenHash);
    sent.length = 0;
    const nextHash = await hashControlToken('tok-alice-2');
    await db.transaction((tx) =>
      insertOutboxEvent(tx, {
        id: 'seat-change-3',
        message: SeatControlChanged({
          ownerId: 'alice',
          clientId: 'alice-phone',
          tokenHash: nextHash,
          epoch: 3,
        }),
        nowIso: new Date(NOW_MS).toISOString(),
        availableAt: new Date(NOW_MS),
      })
    );
    await drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId,
      registry,
      eventIds: ['seat-change-3'],
    });
    expect(sent).toEqual([
      {
        topic: matchRoomTopic('standalone-game'),
        type: SeatControlChanged.type,
        payload: {
          ownerId: 'alice',
          clientId: 'alice-phone',
          tokenHash: nextHash,
          epoch: 3,
        },
        options: { mayBegin: false },
      },
    ]);
  } finally {
    await db.disconnect();
  }
});

async function openTrackedEmptyControlRoom(db: SqlClient) {
  const sent: SentRecord[] = [];
  const deviceQueries: string[] = [];
  const registry = registryFor({
    ...recordingRooms([]),
    send: async (topic, _id, message, options) => {
      sent.push({
        topic,
        type: message.type,
        payload: message.payload,
        options,
      });
      return {
        ok: true,
        state: {
          [MATCH_GAME_KEY]: {
            id: 'standalone-game',
            white_id: 'alice',
            black_id: 'bob',
            fen: 'stub:0',
            pgn: '',
            revision: 0,
            turn: 'alice',
            outcome: 'ongoing',
            reason: null,
            paused_at_ms: null,
          },
        },
      };
    },
  });
  const trackedDb: SqlClient = {
    ...db,
    query: (statement) => {
      if (statement.sql.includes('chess_multiplayer_device_control'))
        deviceQueries.push(statement.sql);
      return db.query(statement);
    },
  };
  const passOn = registry.get('chess.match-room-state')?.prepareAndBind;
  if (!passOn) throw new Error('Missing chess.match-room-state');
  return { sent, deviceQueries, trackedDb, passOn };
}

test('tellMatchRoom seeds seat controls at revision 0 for empty seatControls and skips lookup at revision > 0', async () => {
  const db = await openRoomDb();
  try {
    await seedStandaloneOpening(db, await hashControlToken('tok-alice'));
    const { sent, deviceQueries, trackedDb, passOn } =
      await openTrackedEmptyControlRoom(db);
    const baseGame = {
      id: 'standalone-game',
      white_id: 'alice',
      black_id: 'bob',
      fen: 'stub:0',
      pgn: '',
      turn: 'alice',
      outcome: 'ongoing' as const,
      reason: null,
      paused_at_ms: null,
    };
    const ctx = (eventId: string) => ({
      db: trackedDb,
      clock: { now: () => NOW_MS },
      createId: () => `gen-${eventId}`,
      eventId,
    });
    await passOn(ctx('rev-1'), { ...baseGame, revision: 1 });
    expect(deviceQueries).toEqual([]);
    expect(
      sent.filter((call) => call.type === SeatControlChanged.type)
    ).toEqual([]);
    await passOn(ctx('rev-0'), { ...baseGame, revision: 0 });
    expect(deviceQueries).toHaveLength(1);
    expect(
      sent.filter((call) => call.type === SeatControlChanged.type)
    ).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});

function recordOpeningReads(db: SqlClient) {
  const reads: string[] = [];
  const trackedDb: SqlClient = {
    ...db,
    query: (statement) => {
      reads.push(statement.sql);
      return db.query(statement);
    },
  };
  return { reads, trackedDb };
}

function createRecordingStorage() {
  const entries: LogEntry[] = [];
  const dedup = new Map<string, CommandDedupOutcome>();
  const commitIds: string[] = [];
  const storage: RoomStorage = {
    loadLiveState: async () => null,
    replaceLiveState: async () => false,
    eraseIdentity: async () => undefined,
    loadEventsAfter: async (_t, afterSeq, limit) => {
      const after = entries.filter((entry) => entry.seq > afterSeq);
      return limit === undefined ? after : after.slice(0, limit);
    },
    getLastSeq: async () => entries.at(-1)?.seq ?? 0,
    commitCommand: async (_t, id, batch) => {
      commitIds.push(id);
      if (dedup.has(id)) return;
      entries.push(...batch);
      dedup.set(id, { kind: 'committed', entries: [...batch] });
    },
    getDedupOutcome: async (_t, id) => dedup.get(id) ?? null,
    putDedupOutcome: async (_t, id, outcome) => {
      if (!dedup.has(id)) dedup.set(id, outcome);
    },
  };
  return { entries, dedup, commitIds, storage };
}

async function openAtomicRoomPassOn(topic: string) {
  const recorded = createRecordingStorage();
  const server = new RoomServer({
    topic,
    module: matchRoomModule,
    storage: recorded.storage,
    clock: { now: () => NOW_MS },
  });
  await server.ready;
  const sent: SentRecord[] = [];
  const registry = registryFor({
    ...recordingRooms([]),
    send: async (to, commandId, payload, options) => {
      sent.push({
        topic: to,
        type: payload.type,
        payload: payload.payload,
        options,
      });
      return server.injectServiceCommand({
        id: commandId,
        payload,
        identity: ROOM_SERVICE_IDENTITY,
        ...(options?.isLast === undefined ? {} : { isLast: options.isLast }),
        ...(options?.mayBegin === undefined
          ? {}
          : { mayBegin: options.mayBegin }),
      });
    },
  });
  const passOn = registry.get('chess.match-room-state')?.prepareAndBind;
  if (!passOn) throw new Error('Missing chess.match-room-state');
  return { recorded, server, sent, passOn };
}

test.each([true, false])(
  'opening commits both controls once even after replay with initialPublication %s',
  async (initial) => {
    const db = await openRoomDb();
    try {
      const aliceHash = await hashControlToken('tok-alice');
      const bobHash = await hashControlToken('tok-bob');
      await seedStandaloneOpening(db, aliceHash);
      await db.run(sql`INSERT INTO chess_multiplayer_device_control
      (id, owner_id, client_id, token_hash, epoch)
      VALUES ('bob', 'bob', 'bob-phone', ${bobHash}, 4)`);
      const { recorded, server, sent, passOn } = await openAtomicRoomPassOn(
        matchRoomTopic('standalone-game')
      );
      const opening = {
        ...(initial ? { initialPublication: true } : {}),
        id: 'standalone-game',
        white_id: 'alice',
        black_id: 'bob',
        fen: 'stub:0',
        pgn: '',
        revision: 0,
        turn: 'alice',
        outcome: 'ongoing' as const,
        reason: null,
        paused_at_ms: null,
      };
      const { reads, trackedDb } = recordOpeningReads(db);
      const ctx = {
        db: trackedDb,
        clock: { now: () => NOW_MS },
        createId: () => 'gen-seed',
        eventId: 'opening-evt-1',
      };
      await passOn(ctx, opening);
      expect(reads).toHaveLength(2);
      expect(reads[0]).toContain('chess_multiplayer_device_control');
      expect(reads[0]).toContain('chess_multiplayer_games');
      expect(reads[1]).toContain('revision, outcome');
      expect(sent.map((call) => [call.type, call.options])).toEqual([
        ...(initial
          ? []
          : [['chess-match/game-changed', { isLast: false, mayBegin: false }]]),
        [SeedMatchRoom.type, { isLast: false, mayBegin: true }],
      ]);
      expect(recorded.commitIds).toEqual(['match-publication:opening-evt-1']);
      expect(recorded.entries).toHaveLength(3);
      const state = await server.readCommittedState();
      expect(matchRoomGame(state)?.id).toBe('standalone-game');
      expect(readMatchSeatControls(state)).toEqual({
        alice: { clientId: 'alice-tab', tokenHash: aliceHash, epoch: 2 },
        bob: { clientId: 'bob-phone', tokenHash: bobHash, epoch: 4 },
      });
      await passOn(ctx, opening);
      expect(recorded.commitIds).toEqual(['match-publication:opening-evt-1']);
      expect(recorded.entries).toHaveLength(3);
    } finally {
      await db.disconnect();
    }
  }
);

test('an opening without active controls differs from a missing, advanced, ended or deleted match', async () => {
  const db = await openRoomDb();
  try {
    const read = () =>
      readOpeningSeatControls(db, 'standalone-game', ['alice', 'bob']);
    expect(await read()).toBeNull();
    await seedStandaloneOpening(db, await hashControlToken('alice'));
    await db.run(
      sql`UPDATE chess_multiplayer_device_control SET deleted_at = '2026-01-01T00:00:00Z' WHERE owner_id = 'alice'`
    );
    expect(await read()).toEqual([]);
    await db.run(
      sql`UPDATE chess_multiplayer_games SET revision = 1 WHERE id = 'standalone-game'`
    );
    expect(await read()).toBeNull();
    await db.run(
      sql`UPDATE chess_multiplayer_games SET revision = 0, outcome = 'draw' WHERE id = 'standalone-game'`
    );
    expect(await read()).toBeNull();
    await db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = 'ongoing', deleted_at = '2026-01-01T00:00:00Z' WHERE id = 'standalone-game'`
    );
    expect(await read()).toBeNull();
  } finally {
    await db.disconnect();
  }
});
