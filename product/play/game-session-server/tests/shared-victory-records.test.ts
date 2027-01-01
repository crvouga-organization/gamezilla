import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { PROFILE_MATCH_QUERIES } from '@product/game-matchmaking-shared/profile-match-queries';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const NEWEST_FIRST = ['whole table', 'three', 'two', 'one'];

const SHOWN = [
  { person: 'white', won: 2, results: ['draw', 'lost', 'won', 'won'] },
  { person: 'black', won: 1, results: ['draw', 'won', 'lost', 'lost'] },
  { person: 'red', won: 2, results: ['draw', 'won', 'won', 'lost'] },
  { person: 'blue', won: 1, results: ['draw', 'won', 'lost', 'lost'] },
];

const LEADERBOARD = [
  { person: 'red', wins: 2, games: 4, rank: 1 },
  { person: 'white', wins: 2, games: 4, rank: 1 },
  { person: 'black', wins: 1, games: 4, rank: 3 },
  { person: 'blue', wins: 1, games: 4, rank: 3 },
];

async function openPlayedGames() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    syncEngineTopicSeq,
    finishedSessions,
  ]);
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, fen, white_id, black_id, red_id, blue_id, outcome, winners)
    VALUES
    ('one', '2026-12-01', 'fen', 'white', 'black', 'red', 'blue', 'white', NULL),
    ('two', '2026-12-02', 'fen', 'white', 'black', 'red', 'blue', 'draw', 'white,red'),
    ('three', '2026-12-03', 'fen', 'white', 'black', 'red', 'blue', 'draw', 'black,red,blue'),
    ('whole table', '2026-12-04', 'fen', 'white', 'black', 'red', 'blue', 'draw', NULL)`);
  await db.run(sql`UPDATE chess_multiplayer_games SET stakes='rated'`);
  return { db, [Symbol.asyncDispose]: () => db.disconnect() };
}

async function shownTo(db: SqlClient, person: string, loaded: boolean) {
  const finishedReads: string[] = [];
  const watched: SqlClient = {
    ...db,
    query: (statement) => {
      if (/chess_multiplayer_games[\s\S]*outcome IN/.test(statement.sql))
        finishedReads.push(statement.sql);
      return db.query(statement);
    },
  };
  const deps = {
    db: withScopedRequestCache(watched),
    registry: queryRegistry([
      multiplayerSessionQuery,
      ...PROFILE_MATCH_QUERIES,
    ]),
    runners: resultRunnerRegistry(profileMatchRunners(createTurnGames([]))),
    auth: {
      actorId: person,
      deviceId: 'device',
      accountId: person,
      isAnon: false,
      now: () => new Date(0),
    },
    nextCheckpoint: () => 'checkpoint',
  };
  const session = loaded
    ? runQuery(deps, { name: 'chessMultiplayerSession', params: {} })
    : undefined;
  const shown = await Promise.all(
    ['matchRecord', 'matchActivity', 'matchLeaderboard'].map((name) =>
      runQuery(deps, { name, params: { userId: person } })
    )
  );
  await session;
  return { shown, finishedReads: finishedReads.length };
}

test.each([
  { source: 'the database', loaded: false, finishedReads: 1 },
  { source: 'the games already loaded', loaded: true, finishedReads: 0 },
])(
  'from $source, everybody who shares a victory has won it and nobody else has',
  async ({ loaded, finishedReads }) => {
    await using played = await openPlayedGames();
    for (const { person, won, results } of SHOWN) {
      const read = await shownTo(played.db, person, loaded);
      const recent = NEWEST_FIRST.map((id, index) => ({
        id,
        result: results[index],
      }));
      expect(read).toMatchObject({
        finishedReads,
        shown: [
          { result: { value: { finished: 4, won, drawn: 1 } } },
          { result: { value: { recent } } },
          {
            result: { value: { overall: { entries: LEADERBOARD, total: 4 } } },
          },
        ],
      });
    }
  }
);
