import { expect, test } from 'bun:test';
import { ownAccountDevices } from '@libs/auth-shared-ts/own-account-devices-query';
import { ownUser } from '@libs/auth-shared-ts/own-user-query';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import { userProfileViewRunner } from '@libs/friends-server-ts/social-profile-runners';
import { friendRequests } from '@libs/friends-shared-ts/friend-requests-query';
import { friendships } from '@libs/friends-shared-ts/friendships-query';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import { userBlocks } from '@libs/friends-shared-ts/user-blocks-query';
import { ownPrivacySettings } from '@libs/profile-shared-ts/own-privacy-settings-query';
import { ownProfileDetails } from '@libs/profile-shared-ts/own-profile-details-query';
import { ownProfile } from '@libs/profile-shared-ts/own-profile-query';
import { userProfileView } from '@libs/profile-shared-ts/social-result-queries';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  requestReadSharing,
  withScopedRequestCache,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { resultRunnerRegistry } from '@pkgs/sync-engine-results-shared-ts/result-runner';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';

const STAMP = '2026-12-18T00:00:00.000Z';

async function openStartupSchema() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...PROFILE_TABLES, ...FRIENDS_TABLES])
  );
  await db.run(sql`
    CREATE TABLE client_config (
      id TEXT PRIMARY KEY, value TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE chess_multiplayer_games (
      id TEXT PRIMARY KEY, outcome TEXT,
      white_id TEXT, black_id TEXT, red_id TEXT, blue_id TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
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
  return db;
}

const sharedGamesProbe = defineQuery({
  name: 'sharedGamesProbe',
  async run(ctx) {
    const games = await requestReadSharing.shareRows(
      ctx.db,
      'chess_multiplayer_games',
      `chess_multiplayer_games:${ctx.env.actorId}`,
      () =>
        ctx.db.query(
          sql`SELECT * FROM chess_multiplayer_games WHERE white_id = ${ctx.env.actorId} ORDER BY id`
        )
    );
    return { chess_multiplayer_games: games };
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
    resolveAuth: () =>
      Promise.resolve({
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
    expect(JSON.stringify(responses)).toBe(JSON.stringify(alone));
    expect(statements).toHaveLength(7);
    expect(statements.filter((s) => s.includes('profile_row'))).toHaveLength(0);
    expect(
      statements.filter((s) => s.includes('profile_privacy_settings'))
    ).toHaveLength(1);
    expect(
      statements.filter((s) => s.includes('friends_requests'))
    ).toHaveLength(1);
    expect(statements.filter((s) => s.includes('auth_users'))).toHaveLength(1);
    expect(
      statements.filter((s) => s.includes('chess_multiplayer_games'))
    ).toHaveLength(1);
  } finally {
    await rawDb.disconnect();
  }
});
