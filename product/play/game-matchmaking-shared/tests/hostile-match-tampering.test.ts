import { expect, test } from 'bun:test';
import { lockOwners } from '@platform/matchmaking-sql-shared/owner-repository';
import {
  matchmakingOwners,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { PostgresSqlClient } from '@platform/sql-client-shared/interface';
import { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  eraseMultiplayer,
  withdrawMultiplayer,
} from '@product/game-matchmaking-shared/account-privacy';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  askedStakes,
  stakesOf,
} from '@product/game-matchmaking-shared/match-choice';
import {
  MATCH_GAME_KEY,
  MatchMoveApplied,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import { openConformanceDb } from '@product/permissions-shared/world';
import { countingRules } from './counting-rules';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const NOW_MS = Date.parse('2026-12-30T00:00:00.000Z');
const RULES = createTurnGames([
  {
    rules: countingRules('counting'),
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counting/',
        notice: {
          side: (s) => s,
          ending: () => undefined,
          timeoutDraw: () => 'flag',
        },
      },
      history: { record: () => '' },
    },
  },
]);

const SETTLED: MatchRoomGame = {
  id: 'game-settled',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'counting:4',
  pgn: '1 2 3 4',
  revision: 4,
  turn: '',
  outcome: 'white',
  winners: null,
  reason: 'resignation',
  time_control: 'counting/5+0',
  white_ms: 100_000,
  black_ms: 90_000,
  clock_at_ms: null,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: 'alice',
  draw_votes: null,
  rematch_votes: null,
  rematch_of: null,
  white_rating: '1500?',
  black_rating: '1500?',
  white_rating_diff: 15,
  black_rating_diff: -15,
  setup_ready: null,
  stakes: 'rated',
};

const ONGOING: MultiplayerGame = {
  id: 'game-race',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'counting:0',
  pgn: '',
  revision: 0,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: 'counting/5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: NOW_MS,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  rematch_of: null,
  white_rating: '1500?',
  black_rating: '1500?',
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

function makeFailingRooms() {
  return {
    read: async () => {
      throw new Error('DO unreachable');
    },
    hasAuthority: async () => true,
    setAvailability: async () => {},
    send: async () => {
      throw new Error('DO unreachable');
    },
    disconnect: async () => {},
    sendAndDisconnect: async () => {
      throw new Error('DO unreachable');
    },
    eraseIdentity: async () => {},
  };
}

function makeRecordingPgTx() {
  const queries: { sql: string; values: readonly unknown[] }[] = [];
  const tx: PostgresSqlClient = {
    dbScope: new PostgresDbScope('public'),
    connect: async () => {},
    disconnect: async () => {},
    query: async (q) => {
      queries.push({ sql: q.sql, values: q.values });
      return [];
    },
    run: async (q) => {
      queries.push({ sql: q.sql, values: q.values });
      return { changes: 0, lastInsertRowid: 0 };
    },
    transaction: async (fn) => fn(tx),
    prepare: () => {
      throw new Error('unused');
    },
  };
  return { tx, queries };
}

test('RT-04: matchRoomModule blocks mutations on settled games while allowing PII redaction', () => {
  const state = { [MATCH_GAME_KEY]: SETTLED };
  const tampered: MatchRoomGame[] = [
    { ...SETTLED, revision: 5, outcome: 'black' },
    { ...SETTLED, revision: 5, outcome: 'draw' },
    { ...SETTLED, revision: 5, outcome: 'ongoing' },
    { ...SETTLED, revision: 5, reason: 'forged' },
    { ...SETTLED, revision: 5, winners: 'black' },
    { ...SETTLED, revision: 5, white_rating_diff: 200 },
    { ...SETTLED, revision: 5, white_id: 'mallory' },
  ];
  for (const candidate of tampered) {
    const result = matchRoomModule.decide(
      state,
      {
        id: 'match-pub:1',
        ts: NOW_MS,
        payload: MultiplayerGameChanged(candidate),
      },
      ROOM_SERVICE_IDENTITY
    );
    expect(result).toEqual({ ok: true, events: [] });
  }
  const reduced = matchRoomModule.reduce(
    state,
    MatchMoveApplied({
      id: SETTLED.id,
      revision: 5,
      fen: 'counting:5',
      pgnDelta: '5',
      turn: 'bob',
      outcome: 'black',
      winners: null,
      reason: 'forged',
    })
  );
  expect(matchRoomGame(reduced)?.outcome).toBe('white');
  const redacted = matchRoomModule.decide(
    state,
    {
      id: 'match-pub:redact',
      ts: NOW_MS,
      payload: MultiplayerGameChanged({
        ...SETTLED,
        revision: 5,
        white_id: `deleted:${SETTLED.id}:white`,
        rematch_offer_by: '',
      }),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(redacted.ok).toBe(true);
  if (redacted.ok) expect(redacted.events).toHaveLength(1);
});

test('RT-04: updateGameRow guards settled and concurrent writes', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    await reconcileOutbox(db);
    await seedMultiplayerGame(db, ONGOING);
    const repo = new MultiplayerGameRepository(db);
    const settled = await repo.save(
      ONGOING,
      { ...ONGOING, revision: 1, outcome: 'white', reason: 'resignation' },
      NOW_MS,
      { server: false }
    );
    await expect(
      repo.save(
        ONGOING,
        { ...ONGOING, revision: 1, outcome: 'black', reason: 'forged' },
        NOW_MS,
        { server: false }
      )
    ).rejects.toThrow('concurrently');
    await expect(
      repo.save(
        settled,
        { ...settled, revision: 2, outcome: 'black', reason: 'overwritten' },
        NOW_MS,
        { server: false }
      )
    ).rejects.toThrow('settled');
    expect((await repo.byId('game-race'))?.outcome).toBe('white');
  } finally {
    await db.disconnect();
  }
});

test('RT-04: withdrawMultiplayer propagates DO errors instead of silently overwriting SQL', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
  ]);
  try {
    await reconcileOutbox(db);
    const iso = new Date(NOW_MS).toISOString();
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, time_control, created_at, updated_at, deleted_at)
      VALUES (${'live-1'}, ${'live-1'}, ${'alice'}, ${'bob'}, ${'counting:0'}, ${''}, ${0}, ${'alice'}, ${'ongoing'}, ${null}, ${'counting/5+0'}, ${iso}, ${iso}, ${null})`);
    const env = {
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(NOW_MS),
      serverNow: () => new Date(NOW_MS),
      createId: () => 'req-1',
      rooms: makeFailingRooms(),
    };
    const loadRules = async () => RULES;
    await expect(
      db.transaction((tx) => withdrawMultiplayer({ tx, env }, loadRules))
    ).rejects.toThrow('DO unreachable');
    const [row] = await db.query(
      sql<{
        outcome: string;
      }>`SELECT outcome FROM chess_multiplayer_games WHERE id = ${'live-1'}`
    );
    expect(row?.outcome).toBe('ongoing');
  } finally {
    await db.disconnect();
  }
});

test('RT-04: eraseMultiplayer soft-deletes and scrubs chess_multiplayer_hidden for settled matches', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    await reconcileOutbox(db);
    const iso = new Date(NOW_MS).toISOString();
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, created_at, updated_at, deleted_at)
      VALUES (${'hidden-done'}, ${'hidden-done'}, ${'alice'}, ${'bob'}, ${'counting:2'}, ${''}, ${2}, ${''}, ${'white'}, ${'done'}, ${iso}, ${iso}, ${null}),
             (${'hidden-live'}, ${'hidden-live'}, ${'alice'}, ${'bob'}, ${'counting:1'}, ${''}, ${1}, ${'alice'}, ${'ongoing'}, ${null}, ${iso}, ${iso}, ${null})`);
    await db.run(sql`INSERT INTO chess_multiplayer_hidden
      (id, game_id, hidden, created_at, updated_at, deleted_at)
      VALUES (${'hidden-done'}, ${'hidden-done'}, ${'secret-deck-state'}, ${iso}, ${iso}, ${null}),
             (${'hidden-live'}, ${'hidden-live'}, ${'live-deck-state'}, ${iso}, ${iso}, ${null})`);
    const env = {
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(NOW_MS),
      serverNow: () => new Date(NOW_MS),
      createId: () => 'erase-1',
    };
    await db.transaction((tx) => eraseMultiplayer({ tx, env }));
    const settled = await db.query(
      sql<{
        hidden: string;
        deleted_at: string | null;
      }>`SELECT hidden, deleted_at FROM chess_multiplayer_hidden WHERE game_id = ${'hidden-done'}`
    );
    expect(settled).toHaveLength(1);
    expect(settled[0]?.hidden).toBe('');
    expect(settled[0]?.deleted_at).not.toBeNull();
    const activeSettled = await db.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_multiplayer_hidden WHERE game_id = ${'hidden-done'} AND deleted_at IS NULL`
    );
    expect(activeSettled).toEqual([]);
    const live = await db.query(
      sql<{
        hidden: string;
        deleted_at: string | null;
      }>`SELECT hidden, deleted_at FROM chess_multiplayer_hidden WHERE game_id = ${'hidden-live'}`
    );
    expect(live).toEqual([{ hidden: 'live-deck-state', deleted_at: null }]);
  } finally {
    await db.disconnect();
  }
});

test('RT-09: readManyForUpdate and lockOwners emit sorted SELECT ... FOR UPDATE on Postgres tx', async () => {
  const { tx, queries } = makeRecordingPgTx();
  await new MultiplayerRatingRepository(tx).readManyForUpdate(
    ['zoe', 'amy'],
    'counting:blitz',
    NOW_MS
  );
  expect(queries[0]?.sql).toContain('ORDER BY owner_id');
  expect(queries[0]?.sql).toContain('FOR UPDATE');
  expect(queries[0]?.values[0]).toContain('amy');
  expect(queries[0]?.values[1]).toContain('zoe');
  expect(queries[1]?.sql).toContain('ON CONFLICT (id) DO NOTHING');
  const amyIdx = queries[1]?.values.findIndex(
    (v) => typeof v === 'string' && v.includes('amy')
  );
  const zoeIdx = queries[1]?.values.findIndex(
    (v) => typeof v === 'string' && v.includes('zoe')
  );
  expect(amyIdx).toBeGreaterThanOrEqual(0);
  expect(zoeIdx).toBeGreaterThan(amyIdx ?? -1);
  expect(queries[2]?.sql).toContain('ORDER BY owner_id');
  expect(queries[2]?.sql).toContain('FOR UPDATE');
  expect(queries[2]?.values[0]).toContain('amy');
  expect(queries[2]?.values[1]).toContain('zoe');

  queries.length = 0;
  await lockOwners(tx, ['zoe', 'amy'], new Date(NOW_MS).toISOString());
  expect(queries[0]?.sql).toContain('ORDER BY id');
  expect(queries[0]?.sql).toContain('FOR UPDATE');
  expect(queries[0]?.values).toEqual(['amy', 'zoe']);
  expect(queries[2]?.sql).toContain('ORDER BY id');
  expect(queries[2]?.sql).toContain('FOR UPDATE');
});

test('RT-04: matchRoomModule allows once-only rating_diff attachment on rated ended matches only', () => {
  const unratedEnd: MatchRoomGame = {
    ...SETTLED,
    white_rating_diff: null,
    black_rating_diff: null,
  };
  const ratedState = { [MATCH_GAME_KEY]: unratedEnd };
  const attached = matchRoomModule.decide(
    ratedState,
    {
      id: 'match-pub:diff',
      ts: NOW_MS,
      payload: MultiplayerGameChanged({
        ...unratedEnd,
        revision: 5,
        white_rating_diff: 15,
        black_rating_diff: -15,
      }),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(attached.ok && attached.events.length).toBe(1);
  for (const altered of [
    { ...SETTLED, revision: 5, white_rating_diff: 200 },
    { ...SETTLED, revision: 5, white_rating_diff: null },
  ]) {
    expect(
      matchRoomModule.decide(
        { [MATCH_GAME_KEY]: SETTLED },
        {
          id: 'match-pub:alter',
          ts: NOW_MS,
          payload: MultiplayerGameChanged(altered),
        },
        ROOM_SERVICE_IDENTITY
      )
    ).toEqual({ ok: true, events: [] });
  }
  const casualEnd: MatchRoomGame = { ...unratedEnd, stakes: 'casual' };
  expect(
    matchRoomModule.decide(
      { [MATCH_GAME_KEY]: casualEnd },
      {
        id: 'match-pub:casual-diff',
        ts: NOW_MS,
        payload: MultiplayerGameChanged({
          ...casualEnd,
          revision: 5,
          white_rating_diff: 15,
        }),
      },
      ROOM_SERVICE_IDENTITY
    )
  ).toEqual({ ok: true, events: [] });
});

test('RT-09: createMultiplayerGame refuses active seat and allows stand-in handoff', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
    matchmakingWaiting,
  ]);
  const seat = (id: string, whiteId: string, blackId: string) =>
    db.transaction((tx) =>
      createMultiplayerGame(
        tx,
        {
          id,
          whiteId,
          blackId,
          timeControl: 'counting/5+0',
          rematchOf: null,
          nowMs: NOW_MS,
          stakes: 'casual',
        },
        RULES
      )
    );
  try {
    await reconcileOutbox(db);
    await seat('active-1', 'alice', 'bob');
    await expect(seat('active-2', 'alice', 'carol')).rejects.toThrow(
      'already in an active multiplayer game'
    );
    await db.run(
      sql`UPDATE chess_multiplayer_games SET stand_ins = ${'black'} WHERE id = ${'active-1'}`
    );
    await expect(seat('active-3', 'alice', 'carol')).rejects.toThrow(
      'already in an active multiplayer game'
    );
    await seat('active-4', 'bob', 'carol');
    const rows = await db.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_multiplayer_games WHERE id = ${'active-4'}`
    );
    expect(rows).toEqual([{ id: 'active-4' }]);
  } finally {
    await db.disconnect();
  }
});

test('RT-11: stakesOf fails closed on absent, unexpected or non-string stakes', () => {
  expect(stakesOf(null)).toBe('casual');
  expect(stakesOf(undefined)).toBe('casual');
  expect(stakesOf({})).toBe('casual');
  expect(stakesOf({ stakes: null })).toBe('casual');
  expect(stakesOf({ stakes: '' })).toBe('casual');
  expect(stakesOf({ stakes: 'RATED' })).toBe('casual');
  expect(stakesOf({ stakes: 'CASUAL' })).toBe('casual');
  expect(stakesOf({ stakes: 'unknown' })).toBe('casual');
  expect(stakesOf({ stakes: 'nearby-offline' })).toBe('casual');
  expect(stakesOf({ stakes: 'casual' })).toBe('casual');
  expect(stakesOf({ stakes: 'rated' })).toBe('rated');
  expect(askedStakes(undefined)).toBe('casual');
  expect(askedStakes(null)).toBe('casual');
  expect(askedStakes(42)).toBe('casual');
  expect(askedStakes(true)).toBe('casual');
  expect(askedStakes({})).toBe('casual');
  expect(askedStakes(['rated'])).toBe('casual');
  expect(askedStakes('RATED')).toBe('casual');
  expect(askedStakes('rated')).toBe('rated');
});

test('RT-04/RT-11: settled stakes flips are blocked while absent stakes agree with casual', () => {
  const legacySettled: MatchRoomGame = { ...SETTLED, stakes: null };
  const agree = matchRoomModule.decide(
    { [MATCH_GAME_KEY]: legacySettled },
    {
      id: 'match-pub:legacy-stakes',
      ts: NOW_MS,
      payload: MultiplayerGameChanged({
        ...legacySettled,
        revision: 5,
        stakes: 'casual',
      }),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(agree.ok && agree.events.length).toBe(1);
  for (const [from, to] of [
    ['rated', 'casual'],
    ['casual', 'rated'],
    [null, 'rated'],
    ['rated', 'unexpected'],
  ] as const) {
    const start: MatchRoomGame = { ...SETTLED, stakes: from };
    const flipped = matchRoomModule.decide(
      { [MATCH_GAME_KEY]: start },
      {
        id: 'match-pub:flip-stakes',
        ts: NOW_MS,
        payload: MultiplayerGameChanged({ ...start, revision: 5, stakes: to }),
      },
      ROOM_SERVICE_IDENTITY
    );
    expect(flipped).toEqual({ ok: true, events: [] });
  }
});
