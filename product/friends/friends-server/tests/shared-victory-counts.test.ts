import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { userActivityFeedRunner } from '@product/friends-server/social-activity-runners';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { friendships } from '@product/friends-shared/friendships-query';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { matchedResult } from '@product/game-matchmaking-shared/match-winners';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { uniqueTables } from '@product/permissions-shared/world';
import { ownPrivacySettings } from '@product/profile-shared/own-privacy-settings-query';
import { ownProfileDetails } from '@product/profile-shared/own-profile-details-query';
import { ownProfile } from '@product/profile-shared/own-profile-query';
import {
  userActivityFeed,
  userProfileView,
} from '@product/profile-shared/social-result-queries';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const OTHER_ACTIVITY_TABLES = [
  defineTable({
    domain: 'spaces',
    name: 'spaces',
    columns: {
      title: 'text',
      host_id: 'text',
      host_member_id: 'text',
      host_account_id: 'text',
    },
  }),
  defineTable({
    domain: 'spaces',
    name: 'spaces_users',
    columns: { space_id: 'text', user_id: 'text', joined: 'boolean' },
  }),
  defineTable({
    domain: 'game',
    name: 'game_lesson_completions',
    columns: { owner_id: 'text', game_id: 'text', lesson_id: 'text' },
  }),
  defineTable({
    domain: 'puzzle_content',
    name: 'puzzle_content_revisions',
    columns: { game_id: 'text', title: 'text' },
  }),
  defineTable({
    domain: 'puzzle_content',
    name: 'puzzle_content_completions',
    columns: { owner_id: 'text', puzzle_revision_id: 'text' },
  }),
  defineTable({
    domain: 'puzzle_content',
    name: 'puzzle_content_publications',
    columns: {
      owner_id: 'text',
      game_id: 'text',
      published_revision_id: 'text',
      status: 'text',
      published_at: 'timestamp',
    },
  }),
  defineTable({
    domain: 'chess_puzzle',
    name: 'chess_puzzle_rating_events',
    columns: { owner_id: 'text', outcome: 'text', at: 'timestamp' },
  }),
];

const TABLES = uniqueTables([
  ...BILLING_TABLES,
  ...FRIENDS_TABLES,
  ...PROFILE_TABLES,
  ...MULTIPLAYER_TABLES,
  ...OTHER_ACTIVITY_TABLES,
  syncEngineTopicSeq,
]);

const COUNTED = [
  { person: 'white', winsCount: 2, results: ['draw', 'lost', 'won', 'won'] },
  { person: 'black', winsCount: 1, results: ['draw', 'won', 'lost', 'lost'] },
  { person: 'red', winsCount: 2, results: ['draw', 'won', 'won', 'lost'] },
  { person: 'blue', winsCount: 1, results: ['draw', 'won', 'lost', 'lost'] },
];

const NEWEST_FIRST = ['whole table', 'three', 'two', 'one'];

async function openPlayedGames() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(db, registerTables(TABLES));
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, white_id, black_id, red_id, blue_id, outcome, winners)
    VALUES
    ('one', '2026-12-01', 'white', 'black', 'red', 'blue', 'white', NULL),
    ('two', '2026-12-02', 'white', 'black', 'red', 'blue', 'draw', 'white,red'),
    ('three', '2026-12-03', 'white', 'black', 'red', 'blue', 'draw', 'black,red,blue'),
    ('whole table', '2026-12-04', 'white', 'black', 'red', 'blue', 'draw', NULL)`);
  return { db, [Symbol.asyncDispose]: () => db.disconnect() };
}

function readingAs(viewer: string, db: SqlClient) {
  const statements: Sql<unknown>[] = [];
  const watched: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (statement) => db.prepare(statement),
    run: (statement) => db.run(statement),
    transaction: (work, mode) => db.transaction(work, mode),
    query: (statement) => {
      statements.push(statement);
      return db.query(statement);
    },
  };
  const deps = {
    db: withScopedRequestCache(watched),
    registry: queryRegistry([
      friendships,
      multiplayerSessionQuery,
      ownPrivacySettings,
      ownProfile,
      ownProfileDetails,
      userActivityFeed,
      userProfileView,
    ]),
    runners: resultRunnerRegistry([
      userActivityFeedRunner,
      userProfileViewRunner,
    ]),
    auth: {
      actorId: viewer,
      deviceId: 'device',
      accountId: viewer,
      isAnon: false,
      now: () => new Date('2026-12-10T00:00:00.000Z'),
    },
    nextCheckpoint: () => 'checkpoint',
  };
  return {
    statements,
    read: (name: string, params: Readonly<Record<string, string>> = {}) =>
      runQuery(deps, { name, params }),
  };
}

test.each([
  { viewer: 'themselves', self: true },
  { viewer: 'somebody else', self: false },
])(
  'a profile seen by $viewer counts a shared victory as a win for everybody who shares it and for nobody else',
  async ({ self }) => {
    await using played = await openPlayedGames();
    for (const { person, winsCount } of COUNTED) {
      const { read, statements } = readingAs(
        self ? person : 'guest',
        played.db
      );
      expect(await read('userProfileView', { userId: person })).toMatchObject({
        result: { value: { matchesCount: 4, winsCount } },
      });
      expect(statements.some((each) => each.sql.includes('match_total'))).toBe(
        true
      );
    }
  }
);

test('every finished outcome is a win for exactly the people it names', async () => {
  await using played = await openPlayedGames();
  const endings = GAME_SIDES.reduce<readonly (readonly GameSide[])[]>(
    (told, side) => [...told, ...told.map((sides) => [...sides, side])],
    [[]]
  ).filter((sides) => sides.length > 0);
  for (const winners of endings) {
    const { outcome, winners: shared } = matchedResult(winners, GAME_SIDES);
    await played.db.run(sql`DELETE FROM chess_multiplayer_games`);
    await played.db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, white_id, black_id, red_id, blue_id, outcome, winners)
      VALUES ('one', '2026-12-01', 'white', 'black', 'red', 'blue', ${outcome}, ${shared ?? null})`);
    const winning = GAME_SIDES.filter(
      (side) => winners.length < GAME_SIDES.length && winners.includes(side)
    );
    for (const { person } of COUNTED) {
      const { read } = readingAs(person, played.db);
      expect(await read('userProfileView', { userId: person })).toMatchObject({
        result: {
          value: {
            matchesCount: 1,
            winsCount: winning.some((side) => side === person) ? 1 : 0,
          },
        },
      });
    }
  }
});

test('a profile built from the rows a person already loaded counts the same shared victories', async () => {
  await using played = await openPlayedGames();
  for (const { person, winsCount } of COUNTED) {
    const { read, statements } = readingAs(person, played.db);
    await Promise.all(
      [
        ownProfile,
        ownProfileDetails,
        ownPrivacySettings,
        friendships,
        multiplayerSessionQuery,
      ].map(({ name }) => read(name))
    );
    expect(await read('userProfileView', { userId: person })).toMatchObject({
      result: { value: { matchesCount: 4, winsCount } },
    });
    expect(statements.some((each) => each.sql.includes('match_total'))).toBe(
      false
    );
  }
});

test('the activity feed shows a shared victory as won to everybody who shares it and as lost to the others', async () => {
  await using played = await openPlayedGames();
  for (const { person, results } of COUNTED) {
    const feed = await readingAs(person, played.db).read('userActivityFeed', {
      userId: person,
    });
    expect(feed).toMatchObject({
      result: {
        value: {
          items: NEWEST_FIRST.map((id, index) => ({
            id: `match:${id}`,
            matchResult: results[index],
          })),
        },
      },
    });
  }
});

test('finished games are found through the index of each seat and never by reading every game', async () => {
  await using played = await openPlayedGames();
  const { read, statements } = readingAs('white', played.db);
  await read('userProfileView', { userId: 'white' });
  await read('userProfileView', { userId: 'black' });
  await read('userActivityFeed', { userId: 'white' });
  const readingGames = statements.filter((each) =>
    each.sql.includes('chess_multiplayer_games')
  );
  expect(readingGames).toHaveLength(3);
  for (const statement of readingGames) {
    const steps = await played.db.query(
      sql<{ detail: string }>`EXPLAIN QUERY PLAN ${statement}`
    );
    const games = steps
      .map(({ detail }) => detail)
      .filter((detail) => detail.includes('chess_multiplayer_games'));
    expect(games.map((detail) => detail.replace(/ix_\w+/, 'ix'))).toEqual(
      ['white', 'black', 'red', 'blue'].map(
        (seat) => `SEARCH chess_multiplayer_games USING INDEX ix (${seat}_id=?)`
      )
    );
  }
});
