import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { isComputedResult } from '@platform/sync-engine-shared/result-query';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { recommendedFriendsRunner } from '@product/friends-server/recommended-friends-runner';
import {
  userActivityFeedRunner,
  userFriendsListRunner,
} from '@product/friends-server/social-activity-runners';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { recommendedFriends } from '@product/friends-shared/recommended-friends-query';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import {
  userActivityFeed,
  userFriendsList,
  userProfileView,
} from '@product/profile-shared/social-result-queries';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

test('recommendedFriendsRunner limits profile reads to connections and pipelines independent reads', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const sqlStatements: string[] = [];
  const db = {
    async query(statement: Sql<unknown>): Promise<Record<string, unknown>[]> {
      sqlStatements.push(statement.sql);
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      return [];
    },
  };
  await recommendedFriendsRunner.run(
    {
      db,
      env: {
        actorId: 'viewer-1',
        deviceId: 'dev-1',
        accountId: 'viewer-1',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    { limit: 10 }
  );
  expect(maxInFlight).toBeGreaterThanOrEqual(2);
  const candidateSql = sqlStatements.find((s) => s.includes('mutual_counts'));
  expect(candidateSql).toBeDefined();
  const edgeSection =
    candidateSql
      ?.split('mutual_edges AS (')[1]
      ?.split('mutual_counts AS (')[0] ?? '';
  const mutualSection =
    candidateSql
      ?.split('mutual_counts AS (')[1]
      ?.split('shared_space_counts AS (')[0] ?? '';
  const sharedSection =
    candidateSql
      ?.split('shared_space_counts AS (')[1]
      ?.split('GROUP BY su2.user_id')[0] ?? '';
  expect(edgeSection).toContain('INNER JOIN viewer_friends');
  expect(mutualSection).toContain('FROM mutual_edges');
  expect(sharedSection).toContain('su1.user_id =');
  expect(candidateSql).toContain('FROM connected AS c INNER JOIN profile AS p');
});

test('userActivityFeedRunner pipelines visibility checks concurrently for non-self views', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const db = {
    async query(statement: Sql<unknown>): Promise<Record<string, unknown>[]> {
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      if (statement.sql.includes('profile_privacy_settings')) {
        return [{ account_private: true, activity_visibility: 'nobody' }];
      }
      return [];
    },
  };
  const result = await userActivityFeedRunner.run(
    {
      db,
      env: {
        actorId: 'viewer-1',
        deviceId: 'dev-1',
        accountId: 'viewer-1',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    { userId: 'target-2' }
  );
  const feed = isComputedResult(result) ? result.value : result;
  expect(feed.restricted).toBe(true);
  expect(maxInFlight).toBeGreaterThanOrEqual(3);
});

const spacesTable = defineTable({
  domain: 'spaces',
  name: 'spaces',
  columns: {
    title: 'text',
    host_id: 'text',
    host_member_id: 'text',
    host_account_id: 'text',
  },
});
const spacesUsersTable = defineTable({
  domain: 'spaces',
  name: 'spaces_users',
  columns: {
    space_id: 'text',
    user_id: 'text',
    joined: { type: 'boolean', backfill: { sql: 'TRUE' } },
  },
});
const lessonsTable = defineTable({
  domain: 'game',
  name: 'game_lesson_completions',
  columns: { owner_id: 'text', game_id: 'text', lesson_id: 'text' },
});
const revTable = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_revisions',
  columns: {
    document_id: 'text',
    owner_id: 'text',
    game_id: 'text',
    kind: 'text',
    title: 'text',
  },
});
const compTable = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_completions',
  columns: { owner_id: 'text', puzzle_id: 'text', puzzle_revision_id: 'text' },
});
const pubTable = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_publications',
  columns: {
    owner_id: 'text',
    game_id: 'text',
    kind: 'text',
    published_revision_id: 'text',
    status: 'text',
    published_at: 'timestamp',
  },
});
const ratingEventsTable = defineTable({
  domain: 'chess_puzzle',
  name: 'chess_puzzle_rating_events',
  columns: {
    owner_id: 'text',
    puzzle_id: 'text',
    puzzle_rating: 'integer',
    outcome: 'text',
    at: 'timestamp',
  },
});
const PLAYED_GAME = {
  outcome: 'text',
  winners: 'text',
  white_id: 'text',
  black_id: 'text',
  red_id: 'text',
  blue_id: 'text',
} as const;
const matchGamesTable = defineTable({
  domain: 'chess_multiplayer',
  name: 'chess_multiplayer_games',
  columns: PLAYED_GAME,
});
const friendGamesTable = defineTable({
  domain: 'game',
  name: 'game_finished_sessions',
  columns: PLAYED_GAME,
});
const matchHistoryTable = defineTable({
  domain: 'match_history',
  name: 'match_history',
  columns: {
    white_id: 'text',
    black_id: 'text',
    rematch_of: 'text',
    meta: 'integer',
    ratings: 'integer',
    payload: 'text',
  },
});
const matchHistoryExtraSeatsTable = defineTable({
  domain: 'match_history',
  name: 'match_history_extra_seats',
  columns: {
    match_id: 'text',
    owner_id: 'text',
    seat: 'integer',
    ended_at: 'timestamp',
  },
});

const FULL_SOCIAL_TABLES = [
  ...BILLING_TABLES,
  ...FRIENDS_TABLES,
  ...PROFILE_TABLES,
  spacesTable,
  spacesUsersTable,
  lessonsTable,
  revTable,
  compTable,
  pubTable,
  ratingEventsTable,
  matchGamesTable,
  friendGamesTable,
  matchHistoryTable,
  matchHistoryExtraSeatsTable,
];

test('social result runners declare singleStatement so query batches avoid serial snapshot transactions', () => {
  for (const runner of [
    userProfileViewRunner,
    userActivityFeedRunner,
    userFriendsListRunner,
    recommendedFriendsRunner,
  ]) {
    expect('singleStatement' in runner && runner.singleStatement).toBe(true);
  }
});

const BATCH_STAMP = '2026-10-01T00:00:00.000Z';

async function seedSocialBatchDb() {
  const rawDb = await openConformanceDb(FULL_SOCIAL_TABLES);
  await rawDb.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ('alice', 'alice', 'alice', ${BATCH_STAMP}, ${BATCH_STAMP}),
           ('bob', 'bob', 'bob', ${BATCH_STAMP}, ${BATCH_STAMP})
  `);
  await rawDb.run(sql`
    INSERT INTO profile_activity_reactions (id, target_key, target_owner_id, user_id, emoji, created_at, updated_at)
    VALUES ('r1', 'joined:alice', 'alice', 'bob', 'heart', ${BATCH_STAMP}, ${BATCH_STAMP})
  `);
  let txCount = 0;
  const statements: string[] = [];
  const instrumented: SqlClient = {
    connect: () => rawDb.connect(),
    disconnect: () => rawDb.disconnect(),
    query: (q) => {
      statements.push(q.sql);
      return rawDb.query(q);
    },
    run: (q) => rawDb.run(q),
    prepare: (q) => rawDb.prepare(q),
    transaction: (fn, mode) => {
      txCount += 1;
      return rawDb.transaction(fn, mode);
    },
  };
  return { rawDb, instrumented, statements, getTxCount: () => txCount };
}

async function setupSocialBatchFixture() {
  const { rawDb, instrumented, statements, getTxCount } =
    await seedSocialBatchDb();
  let isAnon = false;
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: isAnon ? null : 'alice',
      isAnon,
    }),
    getSql: () => withScopedRequestCache(instrumented),
    queries: queryRegistry([
      userProfileView,
      userActivityFeed,
      userFriendsList,
      recommendedFriends,
    ]),
    queryRunners: resultRunnerRegistry([
      userProfileViewRunner,
      userActivityFeedRunner,
      userFriendsListRunner,
      recommendedFriendsRunner,
    ]),
    mutations: mutationRegistry([]),
    now: () => Date.parse(BATCH_STAMP),
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
  const postBatch = () =>
    app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        queries: [
          { name: 'userProfileView', params: { userId: 'alice' } },
          { name: 'userActivityFeed', params: { userId: 'alice' } },
          { name: 'userFriendsList', params: { userId: 'alice' } },
          { name: 'recommendedFriends', params: { limit: 8 } },
        ],
      }),
    });
  return {
    rawDb,
    statements,
    getTxCount,
    setAnon: (next: boolean) => {
      isAnon = next;
    },
    postBatch,
  };
}

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function arrayOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function resultValueOf(response: unknown): Record<string, unknown> {
  return recordOf(recordOf(recordOf(response)['result'])['value']);
}

test('social result queries execute in parallel with zero snapshot transactions, single-query activity reactions, and zero candidate scans for guests', async () => {
  const fixture = await setupSocialBatchFixture();
  try {
    const res = await fixture.postBatch();
    expect(res.status).toBe(200);
    const responses = arrayOf(recordOf(await res.json())['responses']);
    expect(responses.map((r) => recordOf(r)['status'])).toEqual([
      'ok',
      'ok',
      'ok',
      'ok',
    ]);
    expect(fixture.getTxCount()).toBe(0);
    const firstFeedItem = recordOf(
      arrayOf(resultValueOf(responses[1])['items'])[0]
    );
    expect(firstFeedItem['id']).toBe('joined:alice');
    expect(firstFeedItem['reactions']).toEqual([{ emoji: 'heart', count: 1 }]);
    expect(
      arrayOf(resultValueOf(responses[3])['recommendations']).map(
        (r) => recordOf(r)['userId']
      )
    ).toEqual([]);
    expect(
      fixture.statements.filter((s) => s.includes('client_config'))
    ).toHaveLength(1);
    expect(
      fixture.statements.filter((s) => s.includes('profile_activity_reactions'))
    ).toHaveLength(1);

    fixture.statements.length = 0;
    fixture.setAnon(true);
    const guestRes = await fixture.postBatch();
    expect(guestRes.status).toBe(200);
    expect(fixture.getTxCount()).toBe(0);
    expect(
      fixture.statements.some((s) => s.includes('candidate_profiles'))
    ).toBe(false);
  } finally {
    await fixture.rawDb.disconnect();
  }
});

test('self userActivityFeedRunner and userFriendsListRunner overlap SQL with permission lookup in 1 wave', async () => {
  const env = {
    actorId: 'viewer-1',
    deviceId: 'dev-1',
    accountId: 'viewer-1',
    isAnon: false,
    now: () => new Date(0),
  };

  const runInWaveCount = async (
    work: (db: {
      query: (statement: Sql<unknown>) => Promise<Record<string, unknown>[]>;
    }) => Promise<unknown>
  ) => {
    let inFlight = 0;
    let waves = 0;
    const db = {
      async query(
        _statement: Sql<unknown>
      ): Promise<Record<string, unknown>[]> {
        if (inFlight === 0) waves += 1;
        inFlight += 1;
        await Promise.resolve();
        await Promise.resolve();
        inFlight -= 1;
        return [];
      },
    };
    await work(db);
    return waves;
  };

  expect(
    await runInWaveCount((db) =>
      userActivityFeedRunner.run({ db, env }, { userId: 'viewer-1' })
    )
  ).toBe(1);
  expect(
    await runInWaveCount((db) =>
      userFriendsListRunner.run({ db, env }, { userId: 'viewer-1' })
    )
  ).toBe(1);
});
