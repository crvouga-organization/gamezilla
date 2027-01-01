import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { runResultQuery } from '@platform/sync-engine-server/run-result-query';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { gameAppSubServers } from '@product/app-shell-server/app-sub-servers';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { friendActivityRunner } from '@product/friends-server/friend-activity-runner';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { userAchievementsRunner } from '@product/friends-server/user-achievements-runner';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { keepFinishedSessions } from '@product/game-session-app-module-shared/finished-sessions';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const T1_MS = Date.parse('2026-12-30T10:00:00.000Z');
const T2_MS = Date.parse('2026-12-30T11:00:00.000Z');
const T3_MS = Date.parse('2026-12-30T12:00:00.000Z');
const NOW_MS = Date.parse('2026-12-30T13:00:00.000Z');

const CHESS_FEN =
  'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
const SCHOLARS_PGN = '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#';
const HEARTS_FEN = (() => {
  const entry = PLAYABLE_GAME_DEFINITIONS.find(
    (game) => game.registration.rules.id === 'hearts'
  );
  if (!entry) throw new Error('missing hearts rules');
  return entry.registration.rules.initial();
})();

const unreachable = () => Promise.reject(new Error('not used'));
const EMPTY_ROOMS = {
  read: async () => ({}),
  hasAuthority: unreachable,
  setAvailability: unreachable,
  send: unreachable,
  disconnect: unreachable,
  sendAndDisconnect: unreachable,
  eraseIdentity: unreachable,
};

function envFor(actorId: string, atMs = NOW_MS): MutationEnv {
  return {
    actorId,
    accountId: actorId,
    deviceId: `${actorId}-dev`,
    isAnon: false,
    now: () => new Date(atMs),
    serverNow: () => new Date(atMs),
    createId: () => 'id-1',
    turnGames: TURN_GAMES,
  };
}

function makeFourSeatSession(args: {
  readonly id: string;
  readonly endedAtMs: number;
  readonly outcome: string;
  readonly red: string;
  readonly blue: string;
}) {
  return {
    id: args.id,
    creator: 'alice',
    mode: 'vs-human' as const,
    status: 'completed' as const,
    white: { kind: 'person' as const, person: 'alice' },
    black: { kind: 'person' as const, person: 'bob' },
    red: { kind: 'person' as const, person: args.red },
    blue: { kind: 'person' as const, person: args.blue },
    sides: ['white', 'black', 'red', 'blue'] as (
      | 'white'
      | 'black'
      | 'red'
      | 'blue'
    )[],
    ready: [],
    minutes: 0,
    increment: 0,
    difficulty: {
      white: 'medium' as const,
      black: 'medium' as const,
      red: 'medium' as const,
      blue: 'medium' as const,
    },
    revision: 0,
    startedAt: args.endedAtMs - 60_000,
    endedAt: args.endedAtMs,
    turnStartedAt: null,
    remaining: { white: 0, black: 0, red: 0, blue: 0 },
    turn: 'white' as const,
    fen: HEARTS_FEN,
    moves: [],
    outcome: args.outcome,
    outcomeReason: '',
    drawAcceptedBy: [],
    drawOfferedBy: '',
    declinedOffers: [],
    awaiting: [],
    committed: [],
    standIns: [],
    hadStandIn: false,
  };
}

async function seedUsers(db: SqlClient): Promise<void> {
  await db.run(sql`INSERT INTO profile (id, username, username_norm)
    VALUES ('alice', 'alice', 'alice'),
      ('bob', 'bob', 'bob'),
      ('carol', 'carol', 'carol'),
      ('dan', 'dan', 'dan')`);
  await db.run(sql`INSERT INTO friends_friendships (id, user_low, user_high)
    VALUES ('ab', 'alice', 'bob'),
      ('ac', 'alice', 'carol'),
      ('ad', 'alice', 'dan')`);
}

async function writeCompactMatches(db: SqlClient): Promise<void> {
  const env = envFor('alice', T1_MS);
  await keepFinishedSessions(
    { tx: wrapMutationDb(db, env).tx, env },
    'sp-hearts',
    {
      current: makeFourSeatSession({
        id: 'h-friend',
        endedAtMs: T1_MS,
        outcome: 'white and red win by completed',
        red: 'carol',
        blue: 'dan',
      }),
      history: [],
    }
  );
  // Newer online 4p match involving carol/dan must NOT hide the earlier friend-space hearts match.
  const t2Iso = new Date(T2_MS).toISOString();
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, match_id, created_at, updated_at, white_id, black_id, red_id, blue_id, fen, pgn, revision, turn, outcome, time_control, stakes)
    VALUES ('h-online', 'h-online', ${t2Iso}, ${t2Iso}, 'alice', 'bob', 'carol', 'dan', ${HEARTS_FEN}, '', 1, 'alice', 'ongoing', 'hearts/play', 'casual')`);
  const repo = new MultiplayerGameRepository(db);
  const onlineBefore = await repo.byId('h-online');
  if (!onlineBefore) throw new Error('missing online hearts game');
  await repo.save(
    onlineBefore,
    {
      ...onlineBefore,
      outcome: 'blue',
      reason: 'completed',
      turn: '',
    },
    T2_MS,
    { server: true }
  );
  // Rated online chess match (alice wins, gains rating; bob loses).
  const t3Iso = new Date(T3_MS).toISOString();
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, match_id, created_at, updated_at, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, stakes, white_rating, black_rating)
    VALUES ('c-rated', 'c-rated', ${t3Iso}, ${t3Iso}, 'alice', 'bob', ${CHESS_FEN}, ${SCHOLARS_PGN}, 7, 'alice', 'ongoing', '5+0', 'rated', '1500', '1500')`);
  const chessBefore = await repo.byId('c-rated');
  if (!chessBefore) throw new Error('missing online chess game');
  const chessAfter: MultiplayerGame = {
    ...chessBefore,
    outcome: 'white',
    reason: 'checkmate',
    white_rating_diff: 16,
    black_rating_diff: -16,
    turn: '',
  };
  await repo.save(chessBefore, chessAfter, T3_MS, { server: true });
}

async function verifyFriendActivity(db: SqlClient): Promise<void> {
  const activity = await runResultQuery(
    { db, nextCheckpoint: () => 'cp', auth: envFor('alice') },
    friendActivityRunner,
    { params: {} }
  );
  const at = new Date(T1_MS).toISOString();
  expect(activity).toMatchObject({
    status: 'ok',
    result: {
      value: {
        items: [
          { userId: 'bob', gameId: 'hearts', kind: 'played', at },
          { userId: 'carol', gameId: 'hearts', kind: 'won', at },
          { userId: 'dan', gameId: 'hearts', kind: 'played', at },
        ],
      },
    },
  });
}

async function verifyAchievementsAndProfile(db: SqlClient): Promise<void> {
  const run = <R extends Parameters<typeof runResultQuery>[1]>(
    actor: string,
    runner: R,
    params: unknown
  ) =>
    runResultQuery(
      { db, nextCheckpoint: () => 'cp', auth: envFor(actor) },
      runner,
      { params }
    );
  const aliceAch = await run('alice', userAchievementsRunner, {
    userId: 'alice',
  });
  expect(aliceAch).toMatchObject({
    status: 'ok',
    result: {
      value: {
        played: ['chess', 'hearts'],
        won: ['chess', 'hearts'],
        inSpaces: ['hearts'],
        gainedRating: true,
        sharedWin: true,
        drew: false,
        rematched: false,
      },
    },
  });
  const carolAch = await run('alice', userAchievementsRunner, {
    userId: 'carol',
  });
  expect(carolAch).toMatchObject({
    status: 'ok',
    result: {
      value: {
        played: ['hearts'],
        won: ['hearts'],
        inSpaces: ['hearts'],
        gainedRating: false,
        sharedWin: true,
      },
    },
  });
  const aliceProfile = await run('bob', userProfileViewRunner, {
    userId: 'alice',
  });
  expect(aliceProfile).toMatchObject({
    status: 'ok',
    result: { value: { matchesCount: 3, winsCount: 2 } },
  });
  const carolProfile = await run('alice', userProfileViewRunner, {
    userId: 'carol',
  });
  expect(carolProfile).toMatchObject({
    status: 'ok',
    result: { value: { matchesCount: 2, winsCount: 1 } },
  });
  expect(
    await db.query(sql<{ id: string }>`SELECT id FROM game_finished_sessions`)
  ).toEqual([]);
}

test('friends-server dual-reads compact match_history and match_history_spaces without double counting or losing extra seats', async () => {
  const dbScope = appPostgresDbScope();
  const { sqlClient: db } = createEmulatesPostgresSqlClient({
    seed: 19,
    dbScope,
  });
  const ports = createHarnessAdapters({ seed: 19, startMs: NOW_MS });
  await reconcileDeclaredPostgresSchemas({
    sqlClient: db,
    dbScope,
    logger: createNoopLogger(),
    clock: ports.clock,
    skipAdvisoryLock: true,
    skipIndexReconcile: true,
  });
  gameAppSubServers({ rooms: EMPTY_ROOMS, billing: null });
  try {
    await seedUsers(db);
    await writeCompactMatches(db);
    await db.run(
      sql`DELETE FROM chess_multiplayer_games WHERE chess_multiplayer_games.id = 'h-online'`
    );
    await verifyFriendActivity(db);
    await verifyAchievementsAndProfile(db);
  } finally {
    await db.disconnect();
  }
});
