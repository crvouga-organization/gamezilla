import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { gameAppSubServers } from '@product/app-shell-server/app-sub-servers';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import { loadChessHistoryCodec } from '@product/game-plugins-shared/game-plugins';
import { gameSessionPrivacy } from '@product/game-session-app-module-shared/account-privacy';
import {
  keepFinishedSessions,
  keptSessionOf,
} from '@product/game-session-app-module-shared/finished-sessions';
import {
  FINISHED_SESSIONS_START,
  finishedSessionsQuery,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const NOW_MS = Date.parse('2026-12-31T21:00:00.000Z');
const NOW_ISO = new Date(NOW_MS).toISOString();
const FINAL_FEN =
  'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
const SCHOLARS_PGN = '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#';
const SCHOLARS_MOVES = [
  { uci: 'e2e4', san: 'e4' },
  { uci: 'e7e5', san: 'e5' },
  { uci: 'd1h5', san: 'Qh5' },
  { uci: 'b8c6', san: 'Nc6' },
  { uci: 'f1c4', san: 'Bc4' },
  { uci: 'g8f6', san: 'Nf6' },
  { uci: 'h5f7', san: 'Qxf7#' },
] as const;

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

function envFor(actorId: string): MutationEnv {
  return {
    actorId,
    accountId: actorId,
    deviceId: `${actorId}-dev`,
    isAnon: false,
    now: () => new Date(NOW_MS),
    serverNow: () => new Date(NOW_MS),
    createId: () => 'id-1',
    turnGames: TURN_GAMES,
  };
}

function chessFriendSession() {
  const sides: ('white' | 'black')[] = ['white', 'black'];
  return {
    id: 'ch-friend',
    creator: 'alice',
    mode: 'vs-human' as const,
    status: 'completed' as const,
    white: { kind: 'person' as const, person: 'alice' },
    black: { kind: 'person' as const, person: 'bob' },
    red: { kind: 'closed' as const, person: '' },
    blue: { kind: 'closed' as const, person: '' },
    sides,
    ready: [],
    minutes: 5,
    increment: 0,
    difficulty: {
      white: 'medium' as const,
      black: 'medium' as const,
      red: 'medium' as const,
      blue: 'medium' as const,
    },
    revision: SCHOLARS_MOVES.length,
    startedAt: NOW_MS - 60_000,
    endedAt: NOW_MS,
    turnStartedAt: null,
    remaining: { white: 290_000, black: 292_000, red: 0, blue: 0 },
    turn: 'white' as const,
    fen: FINAL_FEN,
    moves: [...SCHOLARS_MOVES],
    outcome: 'white wins by checkmate',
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

async function verifyOnlineRoundtrip(db: SqlClient): Promise<void> {
  const turnTimes = SCHOLARS_MOVES.map(
    (_, i) =>
      `${String(i + 1)},${i % 2 === 0 ? 'white' : 'black'},1500,${String(300_000 - i * 1_500)};`
  ).join('');
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, match_id, created_at, updated_at, white_id, black_id, fen, pgn, turn_times, revision, turn, outcome, time_control, stakes, white_rating, black_rating)
    VALUES ('ch-online', 'ch-online', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', ${FINAL_FEN}, ${SCHOLARS_PGN}, ${turnTimes}, 7, 'alice', 'ongoing', '5+0', 'rated', '1500?', '1500')`);
  const repo = new MultiplayerGameRepository(db);
  const before = await repo.byId('ch-online');
  if (before === null) throw new Error('missing online game');
  const after: MultiplayerGame = {
    ...before,
    outcome: 'white',
    reason: 'checkmate',
    turn: '',
  };
  await repo.save(before, after, NOW_MS, { server: true });
  const [stub] = await db.query(sql<{ pgn: string; turn_times: string | null }>`
    SELECT pgn, turn_times FROM chess_multiplayer_games WHERE id = 'ch-online'`);
  expect(stub).toEqual({ pgn: '', turn_times: null });
  const [mh] = await db.query(sql<Record<string, unknown>>`
    SELECT id, payload FROM match_history WHERE id = 'ch-online'`);
  expect(String(mh?.['payload']).length).toBeLessThan(40);
  const onlineRead = await runQuery(
    {
      db,
      registry: queryRegistry([multiplayerSessionQuery]),
      auth: envFor('bob'),
      nextCheckpoint: () => 'cp',
    },
    { name: multiplayerSessionQuery.name, params: {} }
  );
  if (!('tables' in onlineRead)) throw new Error(onlineRead.status);
  const wires = onlineRead.tables['chess_multiplayer_games'] ?? [];
  expect(wires).toHaveLength(1);
  const wire = wires[0];
  expect(wire?.['created_at']).toBe(NOW_ISO);
  expect(wire?.['reason']).toBe('checkmate');
  expect(wire?.['fen']).toBe(FINAL_FEN);
  const hydratedPgn = String(wire?.['pgn']);
  expect(hydratedPgn).toContain('4. Qxf7# 1-0');
  expect(
    TURN_GAMES.turnsForPosition(FINAL_FEN)
      ?.moves(FINAL_FEN, hydratedPgn, [])
      .map((move) => move.label)
  ).toEqual(SCHOLARS_MOVES.map((move) => move.san));
}

async function verifyFriendAndPrivacy(db: SqlClient): Promise<void> {
  const aliceEnv = envFor('alice');
  await keepFinishedSessions(
    { tx: wrapMutationDb(db, aliceEnv).tx, env: aliceEnv },
    'sp-chess',
    { current: chessFriendSession(), history: [] }
  );
  expect(
    await db.query(sql<{ id: string }>`SELECT id FROM game_finished_sessions`)
  ).toEqual([]);
  const friendRead = await runQuery(
    {
      db,
      registry: queryRegistry([finishedSessionsQuery]),
      auth: envFor('bob'),
      nextCheckpoint: () => 'cp',
    },
    {
      name: finishedSessionsQuery.name,
      params: { gameId: 'chess', ...FINISHED_SESSIONS_START },
    }
  );
  if (!('tables' in friendRead)) throw new Error(friendRead.status);
  const kept = keptSessionOf(
    friendRead.tables['game_finished_sessions']?.[0] ?? {}
  );
  expect(kept?.moves).toHaveLength(SCHOLARS_MOVES.length);
  expect(kept?.fen).toBe(FINAL_FEN);
  const privacy = gameSessionPrivacy(async () => TURN_GAMES, {
    loadChessCodec: loadChessHistoryCodec,
  });
  await privacy.erase(
    { tx: wrapMutationDb(db, aliceEnv).tx, env: aliceEnv },
    EMPTY_ROOMS
  );
  const bobEnv = envFor('bob');
  const exported = await privacy.snapshot(
    { tx: wrapMutationDb(db, bobEnv).tx, env: bobEnv },
    EMPTY_ROOMS
  );
  const rawHistory =
    typeof exported === 'object' &&
    exported !== null &&
    'match_history' in exported
      ? exported['match_history']
      : [];
  const bobHistory: Record<string, unknown>[] = Array.isArray(rawHistory)
    ? rawHistory.filter(
        (entry): entry is Record<string, unknown> =>
          typeof entry === 'object' && entry !== null && !Array.isArray(entry)
      )
    : [];
  expect(bobHistory).toHaveLength(2);
  for (const entry of bobHistory) {
    expect(entry['white']).toBe('Deleted account');
    expect(entry['black']).toBe('bob');
    expect(String(entry['pgn'])).toContain('4. Qxf7# 1-0');
  }
}

test('real W/AD chess binary end-to-end on Postgres schema', async () => {
  const dbScope = appPostgresDbScope();
  const { sqlClient: db } = createEmulatesPostgresSqlClient({
    seed: 7,
    dbScope,
  });
  const ports = createHarnessAdapters({ seed: 7, startMs: NOW_MS });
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
    await verifyOnlineRoundtrip(db);
    await verifyFriendAndPrivacy(db);
  } finally {
    await db.disconnect();
  }
});
