import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql from '@platform/sql-shared/sql';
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
  bookmark?: Parameters<typeof ownGamesSql>[1]
) {
  const rows = await db.query(
    sql<Record<string, unknown>>`${ownGamesSql(actor, bookmark)}`
  );
  return decodeSessionGameRowsAsync(rows);
}

describe('a finished online match', () => {
  beforeAll(async () => {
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
  });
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
  test('archived rows clear chess_multiplayer_games.pgn while session hydration replays every move', async () => {
    const rows = await db.query(
      sql<{ pgn: string }>`SELECT pgn FROM chess_multiplayer_games`
    );
    expect(rows).toEqual([{ pgn: '' }]);
    const games = await gamesOf('bob');
    expect(games).toHaveLength(1);
    const hydratedPgn = String(games[0]?.['pgn']);
    expect(hydratedPgn).toContain('4. Qxf7# 1-0');
    const replayed =
      TURN_GAMES.turnsForPosition(FINAL_FEN)?.moves(
        FINAL_FEN,
        hydratedPgn,
        []
      ) ?? [];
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
  });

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
