import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  requestReadSharing,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { ownAccountDevices } from '@product/auth-shared/own-account-devices-query';
import { ownUser } from '@product/auth-shared/own-user-query';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { friendRequests } from '@product/friends-shared/friend-requests-query';
import { friendships } from '@product/friends-shared/friendships-query';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { userBlocks } from '@product/friends-shared/user-blocks-query';
import { ownPrivacySettings } from '@product/profile-shared/own-privacy-settings-query';
import { ownProfileDetails } from '@product/profile-shared/own-profile-details-query';
import { ownProfile } from '@product/profile-shared/own-profile-query';
import { userProfileView } from '@product/profile-shared/social-result-queries';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const STAMP = '2026-12-18T00:00:00.000Z';

async function openStartupSchema() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...AUTH_TABLES,
      ...BILLING_TABLES,
      ...PROFILE_TABLES,
      ...FRIENDS_TABLES,
    ])
  );
  await db.run(sql`
    CREATE TABLE client_config (
      id TEXT PRIMARY KEY, value TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE chess_multiplayer_games (
      id TEXT PRIMARY KEY, outcome TEXT, winners TEXT,
      white_id TEXT, black_id TEXT, red_id TEXT, blue_id TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE game_finished_sessions (
      id TEXT PRIMARY KEY, outcome TEXT, winners TEXT,
      white_id TEXT, black_id TEXT, red_id TEXT, blue_id TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE match_history (
      id TEXT PRIMARY KEY, white_id TEXT, black_id TEXT, rematch_of TEXT,
      meta INTEGER, ratings INTEGER, payload TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE match_history_extra_seats (
      id TEXT PRIMARY KEY, match_id TEXT, owner_id TEXT, seat INTEGER,
      ended_at TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `);
  return db;
}

async function seedStartupDb() {
  const db = await openStartupSchema();
  await db.run(sql`
    INSERT INTO auth_users (id, is_anon, created_at, updated_at)
    VALUES ('alice', 0, ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO auth_account_devices (id, user_id, device_id, created_at, updated_at)
    VALUES ('ad-1', 'alice', 'dev-1', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ('alice', 'alice', 'alice', ${STAMP}, ${STAMP}),
      ('bob', 'bob', 'bob', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO profile_details (id, owner_id, city, country, play_style, created_at, updated_at)
    VALUES ('det-1', 'alice', 'Denver', 'US', 'social', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO profile_privacy_settings (id, owner_id, account_private, location_visibility, created_at, updated_at)
    VALUES ('priv-1', 'alice', 0, 'city', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO friends_friendships (id, user_low, user_high, created_at, updated_at)
    VALUES ('f-1', 'alice', 'bob', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
    VALUES ('req-1', 'alice', 'carol', 'pending', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at)
    VALUES ('blk-1', 'alice', 'dave', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (id, outcome, white_id, black_id, created_at, updated_at)
    VALUES ('g-1', 'white', 'alice', 'bob', ${STAMP}, ${STAMP}),
      ('g-2', 'black', 'alice', 'bob', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO game_finished_sessions (id, outcome, white_id, black_id, created_at, updated_at)
    VALUES ('s-1', 'white', 'alice', 'bob', ${STAMP}, ${STAMP})
  `);
  return db;
}

const sharedGamesProbe = defineQuery({
  hydrates: ['chess_multiplayer_games', 'game_finished_sessions'],
  name: 'sharedGamesProbe',
  async run({ db, env }) {
    const [matched, withFriends] = await Promise.all([
      requestReadSharing.shareRows(
        db,
        'chess_multiplayer_games',
        `chess_multiplayer_games:${env.actorId}`,
        () =>
          db.query(
            sql`SELECT * FROM chess_multiplayer_games WHERE white_id = ${env.actorId} ORDER BY id`
          )
      ),
      requestReadSharing.shareRows(
        db,
        'game_finished_sessions',
        `game_finished_sessions:${env.actorId}`,
        () =>
          db.query(
            sql`SELECT * FROM game_finished_sessions WHERE white_id = ${env.actorId} ORDER BY id`
          )
      ),
    ]);
    return {
      chess_multiplayer_games: matched,
      game_finished_sessions: withFriends,
    };
  },
});

const STARTUP_QUERIES = [
  { name: 'ownUser', params: {} },
  { name: 'ownAccountDevices', params: {} },
  { name: 'ownProfile', params: {} },
  { name: 'ownProfileDetails', params: {} },
  { name: 'ownPrivacySettings', params: {} },
  { name: 'friendships', params: {} },
  { name: 'friendRequests', params: {} },
  { name: 'userBlocks', params: {} },
  { name: 'sharedGamesProbe', params: {} },
  { name: 'userProfileView', params: { userId: 'alice' } },
] as const;

function parseResponses(payload: unknown): readonly unknown[] {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('responses' in payload) ||
    !Array.isArray(payload.responses)
  ) {
    throw new Error('expected responses array');
  }
  return payload.responses;
}

async function runStandaloneQueries(
  rawDb: SqlClient,
  registry: ReturnType<typeof queryRegistry>,
  runners: ReturnType<typeof resultRunnerRegistry>
) {
  const auth = {
    actorId: 'alice',
    deviceId: 'dev-1',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(STAMP),
  };
  const alone: unknown[] = [];
  for (const item of STARTUP_QUERIES) {
    alone.push(
      await runQuery(
        {
          db: withScopedRequestCache(rawDb),
          registry,
          runners,
          auth,
          nextCheckpoint: () => '1',
        },
        item
      )
    );
  }
  return alone;
}

async function runBatchAndCount(
  rawDb: SqlClient,
  registry: ReturnType<typeof queryRegistry>,
  runners: ReturnType<typeof resultRunnerRegistry>
) {
  const statements: string[] = [];
  const countingDb: SqlClient = {
    connect: () => rawDb.connect(),
    disconnect: () => rawDb.disconnect(),
    prepare: (q) => rawDb.prepare(q),
    run: (q) => rawDb.run(q),
    transaction: (fn, mode) => rawDb.transaction(fn, mode),
    query: (q) => {
      statements.push(q.sql);
      return rawDb.query(q);
    },
  };
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => countingDb,
    queries: registry,
    queryRunners: runners,
    mutations: mutationRegistry([]),
    now: () => Date.parse(STAMP),
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
  const response = await app.request('http://test/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries: STARTUP_QUERIES }),
  });
  expect(response.status).toBe(200);
  return { responses: parseResponses(await response.json()), statements };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const normalizeCompact = (list: readonly unknown[]) =>
  list.map((entry) => {
    if (!isRecord(entry) || !('result' in entry)) return entry;
    const { hash: _h, result, ...rest } = entry;
    if (!isRecord(result)) return { ...rest, result };
    const rawSources = result['sources'];
    return {
      ...rest,
      result: {
        ...result,
        sources: Array.isArray(rawSources)
          ? rawSources.filter(
              (source) =>
                source !== 'match_history' &&
                source !== 'match_history_extra_seats'
            )
          : rawSources,
      },
    };
  });

test('startup batch coalesces auth, profile, and friends reads and reuses them for self userProfileView with exact parity', async () => {
  const rawDb = await seedStartupDb();
  const registry = queryRegistry([
    ownUser,
    ownAccountDevices,
    ownProfile,
    ownProfileDetails,
    ownPrivacySettings,
    friendships,
    friendRequests,
    userBlocks,
    sharedGamesProbe,
    userProfileView,
  ]);
  const runners = resultRunnerRegistry([userProfileViewRunner]);
  try {
    const alone = await runStandaloneQueries(rawDb, registry, runners);
    const { responses, statements } = await runBatchAndCount(
      rawDb,
      registry,
      runners
    );
    expect(JSON.stringify(normalizeCompact(responses))).toBe(
      JSON.stringify(normalizeCompact(alone))
    );
    expect(responses.at(-1)).toMatchObject({
      result: { value: { matchesCount: 3, winsCount: 2 } },
    });
    expect(statements).toHaveLength(8);
    expect(statements.filter((s) => s.includes('profile_row'))).toHaveLength(0);
    expect(
      statements.filter((s) => s.includes('profile_privacy_settings'))
    ).toHaveLength(1);
    expect(
      statements.filter((s) => s.includes('friends_requests'))
    ).toHaveLength(1);
    expect(statements.filter((s) => s.includes('auth_users'))).toHaveLength(1);
    for (const table of ['chess_multiplayer_games', 'game_finished_sessions'])
      expect(statements.filter((s) => s.includes(table))).toHaveLength(1);
  } finally {
    await rawDb.disconnect();
  }
});

test('profile counts include archived extra seats once and skip removed seats and duplicate live games', async () => {
  const db = await seedStartupDb();
  try {
    const redWon = 1 + 3 * 524288;
    await db.run(sql`
      INSERT INTO match_history (id, white_id, black_id, meta)
      VALUES ('extra', 'bob', 'carol', ${redWon}),
        ('removed', 'bob', 'carol', ${redWon}),
        ('g-1', 'alice', 'bob', ${redWon})
    `);
    await db.run(sql`
      INSERT INTO match_history_extra_seats (id, match_id, owner_id, seat, deleted_at)
      VALUES ('red', 'extra', 'alice', 2, NULL),
        ('gone', 'removed', 'alice', 2, ${STAMP})
    `);
    const response = await runQuery(
      {
        db: withScopedRequestCache(db),
        registry: queryRegistry([userProfileView]),
        runners: resultRunnerRegistry([userProfileViewRunner]),
        auth: {
          actorId: 'alice',
          deviceId: 'dev-1',
          accountId: 'alice',
          isAnon: false,
          now: () => new Date(STAMP),
        },
        nextCheckpoint: () => '1',
      },
      { name: 'userProfileView', params: { userId: 'alice' } }
    );
    expect(response).toMatchObject({
      result: { value: { matchesCount: 4, winsCount: 3 } },
    });
  } finally {
    await db.disconnect();
  }
});
