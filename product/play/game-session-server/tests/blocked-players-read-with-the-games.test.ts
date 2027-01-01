import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { PROFILE_MATCH_QUERIES } from '@product/game-matchmaking-shared/profile-match-queries';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const TURNS_ON_THE_WIRE = 20;

function slowGames(db: SqlClient, events: string[]): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    run: (statement) => db.run(statement),
    prepare: (statement) => db.prepare(statement),
    transaction: (fn, mode) => db.transaction(fn, mode),
    query: async <T extends Record<string, unknown>>(statement: Sql<T>) => {
      const text = statement.sql;
      if (text.startsWith('SELECT blocked_id AS person'))
        events.push('blocked players asked');
      const rows = await db.query(statement);
      if (!text.includes('chess_multiplayer_games')) return rows;
      for (let turn = 0; turn < TURNS_ON_THE_WIRE; turn++)
        await new Promise<void>((resolve) => setImmediate(resolve));
      events.push('games answered');
      return rows;
    },
  };
}

// regression: blocked-players-read-waited-for-the-games
test.each([undefined, { gameId: 'game-a', speed: 'blitz' }])(
  'the board asks for blocked players while the games of the session are still being read (filter %j)',
  async (filter) => {
    const db = await openConformanceDb([
      ...MULTIPLAYER_TABLES,
      ...FRIENDS_TABLES,
      ...PROFILE_TABLES,
      ...BILLING_TABLES,
      finishedSessions,
    ]);
    try {
      const events: string[] = [];
      const deps = {
        db: withScopedRequestCache(slowGames(db, events)),
        registry: queryRegistry([
          multiplayerSessionQuery,
          ...PROFILE_MATCH_QUERIES,
        ]),
        runners: resultRunnerRegistry(profileMatchRunners(createTurnGames([]))),
        auth: {
          actorId: 'me',
          deviceId: 'device',
          accountId: 'me',
          isAnon: false,
          now: () => new Date(0),
        },
        nextCheckpoint: () => 'cp-1',
      };
      await db.run(
        sql`INSERT INTO chess_multiplayer_games
          (id, created_at, fen, time_control, white_id, black_id, outcome)
          VALUES ('one', '2026-10-21', 'game-a-fen', '5+0', 'me', 'b', 'white')`
      );
      const [, board] = await Promise.all([
        runQuery(deps, { name: 'chessMultiplayerSession', params: {} }),
        runQuery(deps, {
          name: 'matchLeaderboard',
          params: { userId: 'me', ...(filter ? { filter } : {}) },
        }),
      ]);
      expect(board).toMatchObject({ status: 'ok' });
      expect(events[0]).toBe('blocked players asked');
      expect(events).toContain('games answered');
    } finally {
      await db.disconnect();
    }
  }
);
