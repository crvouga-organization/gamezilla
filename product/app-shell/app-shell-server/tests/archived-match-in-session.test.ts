import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { withOutboxCausation } from '@platform/outbox-shared/causation';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql, { Sql } from '@platform/sql-shared/sql';
import { prepareMutationPush } from '@platform/sync-engine-server/prepare-mutation-push';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { gameAppSubServers } from '@product/app-shell-server/app-sub-servers';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import {
  decodeSessionGameRowsAsync,
  ownGamesSql,
} from '@product/match-history-shared/match-history-query-sql';
import { MULTIPLAYER_TOPIC_MAP } from '@product/match-projection-shared/topic-map';

const STARTED_ISO = '2026-12-20T10:00:00.000Z';
const ENDED_MS = Date.parse('2026-12-31T21:00:00.000Z');
const FINAL_FEN =
  'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
const PGN = '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#';

const unreachable = () => Promise.reject(new Error('not used'));
const ROOMS = {
  read: async () => ({}),
  hasAuthority: unreachable,
  setAvailability: unreachable,
  send: unreachable,
  disconnect: unreachable,
  sendAndDisconnect: unreachable,
  eraseIdentity: unreachable,
};

const dbScope = appPostgresDbScope();
const { sqlClient: db } = createEmulatesPostgresSqlClient({ seed: 9, dbScope });

async function gamesOf(
  actor: string,
  bookmark?: Parameters<typeof ownGamesSql>[1],
  target = db
) {
  const rows = await target.query(
    Sql.retype<Record<string, unknown>>(ownGamesSql(actor, bookmark))
  );
  return decodeSessionGameRowsAsync(rows);
}

describe('a finished online match', () => {
  beforeAll(seedFinishedMatch);
  afterAll(() => db.disconnect());

  // regression: a-finished-match-changed-when-it-started
  test('a finished match keeps the time it started', async () => {
    const games = await gamesOf('bob');
    expect(games.map((game) => game['created_at'])).toEqual([STARTED_ISO]);
  });

  // regression: a-finished-match-forgot-how-it-ended
  test('a finished match says how it ended', async () => {
    const games = await gamesOf('bob');
    expect(games.map((game) => game['reason'])).toEqual(['resignation']);
  });

  // regression: a-finished-match-lost-its-moves-on-the-device
  test(
    'archived rows clear chess_multiplayer_games.pgn while session hydration replays every move',
    verifyHydratedArchive
  );

  test('a match stored without its moves gets them from the archive', async () => {
    const games = await gamesOf('bob');
    expect(String(games[0]?.['pgn'])).toContain('4. Qxf7# 1-0');
  });

  // regression: a-match-that-ended-while-away-lost-its-moves
  test('a match that ended while its player was away comes back once, with its moves', async () => {
    const games = await gamesOf('bob', {
      mark: '2026-12-25T00:00:00.000Z',
      open: ['daily'],
      changedBehind: false,
    });
    expect(games).toHaveLength(1);
    expect(games[0]?.['outcome']).toBe('white');
    expect(String(games[0]?.['pgn'])).toContain('4. Qxf7#');
  });
});

function pushTestEnv(queries: readonly string[]) {
  return {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'alice-dev',
    isAnon: false,
    now: () => new Date(ENDED_MS),
    serverNow: () => new Date(ENDED_MS),
    createId: () => `evt-${String(queries.length)}`,
  };
}

function countingDbTx(target: typeof db, queries: string[]) {
  return {
    query: <T extends Record<string, unknown>>(
      q: ReturnType<typeof sql<T>>
    ) => {
      queries.push(q.sql);
      return target.query(q);
    },
    run: (q: ReturnType<typeof sql>) => {
      queries.push(q.sql);
      return target.run(q);
    },
  };
}

async function openPushTestDb() {
  const scope = appPostgresDbScope();
  const { sqlClient } = createEmulatesPostgresSqlClient({
    seed: 11,
    dbScope: scope,
  });
  const ports = createHarnessAdapters({ seed: 11, startMs: ENDED_MS });
  await reconcileDeclaredPostgresSchemas({
    sqlClient,
    dbScope: scope,
    logger: createNoopLogger(),
    clock: ports.clock,
    skipAdvisoryLock: true,
    skipIndexReconcile: true,
  });
  return sqlClient;
}

async function expectEmptyStoredPgn(target: typeof db, id: string) {
  const [stub] = await target.query(
    sql<{
      pgn: string;
    }>`SELECT pgn FROM chess_multiplayer_games WHERE id = ${id}`
  );
  expect(stub?.pgn).toBe('');
}

type FinishedMatch = {
  readonly fen: string;
  readonly livePgn: string;
  readonly archivedPgn: string;
  readonly timeControl: string;
  readonly reason: string;
  readonly labels: readonly string[];
};

async function assertEndPushHasHydratedPgn(
  target: typeof db,
  capture: ReturnType<ReturnType<typeof wrapMutationDb>['getCapture']>,
  env: ReturnType<typeof pushTestEnv>,
  match: FinishedMatch
) {
  const push = await prepareMutationPush({
    db: target,
    auth: env,
    captures: [capture],
    topicMap: MULTIPLAYER_TOPIC_MAP,
    rowImageFanout: true,
    now: () => ENDED_MS,
  });
  const expected = {
    id: 'live-push',
    fen: match.fen,
    pgn: match.archivedPgn,
    outcome: 'white',
    reason: match.reason,
    revision: 7,
  };
  expect(await gamesOf('bob', undefined, target)).toMatchObject([expected]);
  for (const topic of ['user:alice', 'user:bob'] as const) {
    const row = push.rowsByTopic
      ?.get(topic)
      ?.['chess_multiplayer_games']?.find((item) => item['id'] === 'live-push');
    expect(row).toMatchObject(expected);
    const moves = TURN_GAMES.turnsForPosition(match.fen)?.moves(
      match.fen,
      String(row?.['pgn']),
      []
    );
    expect(moves?.map((move) => move.label)).toEqual([...match.labels]);
    expect(moves?.at(-1)?.after).toBe(match.fen);
  }
}

async function verifyPushedMatch(match: FinishedMatch) {
  const target = await openPushTestDb();
  try {
    gameAppSubServers({ rooms: ROOMS, billing: null });
    const queries: string[] = [];
    const env = pushTestEnv(queries);
    const countingTx = countingDbTx(target, queries);
    await target.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, created_at, updated_at, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, stakes)
      VALUES ('live-push', 'live-push', ${STARTED_ISO}, ${STARTED_ISO}, 'alice', 'bob', ${match.fen}, ${match.livePgn}, 7, 'alice', 'ongoing', ${match.timeControl}, 'casual')`);
    const endWrap = wrapMutationDb(countingTx, env);
    const endRepo = new MultiplayerGameRepository(
      withOutboxCausation(endWrap.tx, '["alice","end-push"]')
    );
    const beforeEnd = await endRepo.byId('live-push');
    if (beforeEnd === null) throw new Error('missing live-push');
    queries.length = 0;
    await endRepo.save(
      beforeEnd,
      { ...beforeEnd, outcome: 'white', reason: match.reason, turn: '' },
      ENDED_MS,
      { server: true, publish: env }
    );
    expect(
      queries.filter((q) => q.includes('FROM match_history'))
    ).toHaveLength(0);
    await expectEmptyStoredPgn(target, 'live-push');
    await assertEndPushHasHydratedPgn(target, endWrap.getCapture(), env, match);

    const rematchWrap = wrapMutationDb(countingTx, env);
    const rematchRepo = new MultiplayerGameRepository(
      withOutboxCausation(rematchWrap.tx, '["alice","rematch-push"]')
    );
    const beforeRematch = await rematchRepo.byId('live-push');
    if (beforeRematch === null) throw new Error('missing archived live-push');
    queries.length = 0;
    await rematchRepo.save(
      beforeRematch,
      { ...beforeRematch, revision: 8, rematch_offer_by: 'bob' },
      ENDED_MS,
      { server: true, publish: env }
    );
    expect(
      queries.filter((q) => q.includes('FROM match_history'))
    ).toHaveLength(0);
    await expectEmptyStoredPgn(target, 'live-push');
    const rematchRow = rematchWrap
      .getCapture()
      .images['chess_multiplayer_games']?.find(
        (row) => row['id'] === 'live-push'
      );
    expect(rematchRow?.['pgn']).toBe(match.archivedPgn);
    expect(rematchRow?.['rematch_offer_by']).toBe('bob');
    expect(rematchRow?.['revision']).toBe(8);
  } finally {
    await target.disconnect();
  }
}

test('ending and updating an archived match pushes hydrated PGN via withOutboxCausation while Postgres keeps pgn empty', () =>
  verifyPushedMatch({
    fen: FINAL_FEN,
    livePgn: PGN,
    archivedPgn: `[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n${PGN} 1-0`,
    timeControl: '5+0',
    reason: 'checkmate',
    labels: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'],
  }));

test('a Connect Four result push and a reopened session replay the same drops', () =>
  verifyPushedMatch({
    fen: 'c4:1:0010203',
    livePgn: '0010203',
    archivedPgn: '0010203',
    timeControl: 'connect-four/5+0',
    reason: 'four in a row',
    labels: ['1', '1', '2', '1', '3', '1', '4'],
  }));

async function seedFinishedMatch() {
  const ports = createHarnessAdapters({ seed: 9, startMs: ENDED_MS });
  await reconcileDeclaredPostgresSchemas({
    sqlClient: db,
    dbScope,
    logger: createNoopLogger(),
    clock: ports.clock,
    skipAdvisoryLock: true,
    skipIndexReconcile: true,
  });
  gameAppSubServers({ rooms: ROOMS, billing: null });
  await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, created_at, updated_at, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, stakes)
      VALUES ('daily', 'daily', ${STARTED_ISO}, ${STARTED_ISO}, 'alice', 'bob', ${FINAL_FEN}, ${PGN}, 7, 'alice', 'ongoing', '1d', 'casual')`);
  const repository = new MultiplayerGameRepository(db);
  const before = await repository.byId('daily');
  if (before === null) throw new Error('missing game');
  await repository.save(
    before,
    { ...before, outcome: 'white', reason: 'resignation', turn: '' },
    ENDED_MS,
    { server: true }
  );
}

async function verifyHydratedArchive() {
  const rows = await db.query(
    sql<{ pgn: string }>`SELECT pgn FROM chess_multiplayer_games`
  );
  expect(rows).toEqual([{ pgn: '' }]);
  const games = await gamesOf('bob');
  expect(games).toHaveLength(1);
  const hydratedPgn = String(games[0]?.['pgn']);
  expect(hydratedPgn).toContain('4. Qxf7# 1-0');
  const replayed =
    TURN_GAMES.turnsForPosition(FINAL_FEN)?.moves(FINAL_FEN, hydratedPgn, []) ??
    [];
  expect(replayed.map((move) => move.label)).toEqual([
    'e4',
    'e5',
    'Qh5',
    'Nc6',
    'Bc4',
    'Nf6',
    'Qxf7#',
  ]);
  expect(replayed.at(-1)?.after).toBe(FINAL_FEN);
  for (let i = 1; i < replayed.length; i += 1) {
    expect(replayed[i]?.before).toBe(replayed[i - 1]?.after);
  }
}
