import { afterEach, expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { productServerApp } from '@product/app-shell-server/app-sub-servers-core';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { APP as BOOT_APP } from '@product/app-shell-shared/app-subs-boot';
import { openingName } from '@product/chess-companion-shared/openings';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { STANDARD_START_FEN } from '@product/match-history-shared/match-history-codec';
import {
  getLoadedChessHistoryCodec,
  resetRegisteredChessHistoryCodecForTests,
} from '@product/match-history-shared/match-history-codec-registry';
import {
  MATCH_HISTORY_META,
  META_FLAG,
} from '@product/match-history-shared/match-history-meta';

const STARTED_ISO = '2026-12-20T10:00:00.000Z';
const ENDED_MS = Date.parse('2026-12-31T21:00:00.000Z');
const ARCHIVED_PAYLOAD = 'AQYHJ2OEECI5iOdsXQ';
const ARCHIVED_META = 70369285769745n;
const FINAL_FEN =
  'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
const SCHOLARS_SAN = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];

afterEach(() => {
  resetRegisteredChessHistoryCodecForTests();
});

async function openSeededDb() {
  const dbScope = appPostgresDbScope();
  const { sqlClient: db } = createEmulatesPostgresSqlClient({
    seed: 13,
    dbScope,
  });
  const ports = createHarnessAdapters({ seed: 13, startMs: ENDED_MS });
  await reconcileDeclaredPostgresSchemas({
    sqlClient: db,
    dbScope,
    logger: createNoopLogger(),
    clock: ports.clock,
    skipAdvisoryLock: true,
    skipIndexReconcile: true,
  });
  return db;
}

function authFor(actorId: string) {
  return {
    actorId,
    accountId: actorId,
    deviceId: `${actorId}-dev`,
    isAnon: false,
    now: () => new Date(ENDED_MS),
  };
}

async function querySessionGames(
  db: Awaited<ReturnType<typeof openSeededDb>>,
  sessionQuery: NonNullable<(typeof BOOT_APP.queries)[string]>,
  actorId: string
) {
  const result = await runQuery(
    {
      db,
      registry: queryRegistry([sessionQuery]),
      auth: authFor(actorId),
      nextCheckpoint: () => 'cp',
    },
    { name: 'chessMultiplayerSession', params: {} }
  );
  if (!('tables' in result)) throw new Error(result.status);
  return result.tables['chess_multiplayer_games'] ?? [];
}

// regression: cold-worker-missing-chess-codec-loader
test('cold productServerApp hydrates archived binary chess rows lazily without importing app-sub-servers', async () => {
  const meta = MATCH_HISTORY_META.unpack(ARCHIVED_META);
  expect(meta).not.toBeNull();
  expect((meta?.flags ?? 0) & META_FLAG.chessBinary).toBe(
    META_FLAG.chessBinary
  );

  resetRegisteredChessHistoryCodecForTests();
  const app = productServerApp(BOOT_APP);
  const sessionQuery = app.queries['chessMultiplayerSession'];
  expect(sessionQuery).toBeDefined();
  if (sessionQuery === undefined) return;
  expect(getLoadedChessHistoryCodec()).toBeUndefined();
  expect(BOOT_APP.turnGames.games).toHaveLength(0);

  const db = await openSeededDb();
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, created_at, updated_at, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, stakes)
      VALUES ('live-1', 'live-1', ${STARTED_ISO}, ${STARTED_ISO}, 'alice', 'bob', ${STANDARD_START_FEN}, '', 0, 'alice', 'ongoing', '5+0', 'casual')`);

    const liveGames = await querySessionGames(db, sessionQuery, 'alice');
    expect(liveGames).toHaveLength(1);
    expect(liveGames[0]?.['pgn']).toBe('');
    expect(getLoadedChessHistoryCodec()).toBeUndefined();
    expect(BOOT_APP.turnGames.games).toHaveLength(0);

    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, match_id, created_at, updated_at, white_id, black_id, fen, pgn, revision, turn, outcome, reason, time_control, stakes)
      VALUES ('archived-1', 'archived-1', ${STARTED_ISO}, ${STARTED_ISO}, 'alice', 'bob', ${FINAL_FEN}, '', 7, '', 'white', 'checkmate', '5+0', 'casual')`);
    await db.run(sql`INSERT INTO match_history
      (id, white_id, black_id, meta, payload, created_at, updated_at)
      VALUES ('archived-1', 'alice', 'bob', ${Number(ARCHIVED_META)}, ${ARCHIVED_PAYLOAD}, ${STARTED_ISO}, ${STARTED_ISO})`);

    const games = await querySessionGames(db, sessionQuery, 'bob');
    const archived = games.find((row) => row['id'] === 'archived-1');
    expect(archived).toBeDefined();
    const pgn = String(archived?.['pgn'] ?? '');
    expect(pgn).toContain('4. Qxf7# 1-0');
    expect(pgn).not.toMatch(/\[(?:FEN|Variant) "/);
    const pgnMoves = pgn
      .replace(/^\[.*\]$/gm, '')
      .replace(/\d+\./g, ' ')
      .trim()
      .split(/\s+/, 24);
    expect(openingName(pgnMoves)).toBe('Open Game');
    const replayed =
      BOOT_APP.turnGames
        .turnsForPosition(FINAL_FEN)
        ?.moves(FINAL_FEN, pgn, []) ?? [];
    expect(replayed.map((move) => move.label)).toEqual(SCHOLARS_SAN);
    expect(openingName(replayed.map((move) => move.label))).toBe('Open Game');
    expect(replayed.at(-1)?.after).toBe(FINAL_FEN);
  } finally {
    await db.disconnect();
  }
});
