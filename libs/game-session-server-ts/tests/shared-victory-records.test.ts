import { expect, test } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { multiplayerSessionQuery } from '@libs/game-matchmaking-shared-ts/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { PROFILE_MATCH_QUERIES } from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { profileMatchRunners } from '@libs/game-session-server-ts/profile-match-runners';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { withScopedRequestCache } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { resultRunnerRegistry } from '@pkgs/sync-engine-results-shared-ts/result-runner';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';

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
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
  ]);
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, fen, white_id, black_id, red_id, blue_id, outcome)
    VALUES
    ('one', '2026-12-01', 'fen', 'white', 'black', 'red', 'blue', 'white'),
    ('two', '2026-12-02', 'fen', 'white', 'black', 'red', 'blue', 'white,red'),
    ('three', '2026-12-03', 'fen', 'white', 'black', 'red', 'blue', 'black,red,blue'),
    ('whole table', '2026-12-04', 'fen', 'white', 'black', 'red', 'blue', 'draw'),
    ('out of order', '2026-12-05', 'fen', 'white', 'black', 'red', 'blue', 'red,white'),
    ('everybody', '2026-12-06', 'fen', 'white', 'black', 'red', 'blue', 'white,black,red,blue'),
    ('twice', '2026-12-07', 'fen', 'white', 'black', 'red', 'blue', 'white,white'),
    ('nobody', '2026-12-08', 'fen', 'white', 'black', 'red', 'blue', 'white,green')`);
  return { db, [Symbol.asyncDispose]: () => db.disconnect() };
}

async function shownTo(db: SqlClient, person: string, loaded: boolean) {
  const finishedReads: string[] = [];
  const watched: SqlClient = {
    ...db,
    query: (statement) => {
      if (statement.sql.includes('outcome IN'))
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
  'from $source, everybody who shares a victory has won it, nobody else has, and an unreadable result is no result',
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
