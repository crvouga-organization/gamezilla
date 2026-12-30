import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { getLocalSchemaTargetVersion } from '@platform/sync-engine-snapshots-client/local-schema-version';
import { appHeldTopicProgram } from '@product/app-env-client/create-client-pubsub';
import {
  prepare,
  run,
  watchProjection,
} from '@product/app-shell-client/sqlite-program';
import {
  APP,
  SQLITE_HELD_TOPICS,
} from '@product/app-shell-shared/app-subs-boot';
import { harnessClientEnv } from './harness-client-env';

const moduleName = 'program-test.js';
const input = {
  kind: 'held-topics',
  actorId: 'me',
  tables: ['spaces_users', 'profile', 'profile_details'],
  changed: null,
  cached: [],
  filter: true,
} as const;

test('the SQLite subscription program is bound to the boot map and exact channel policy', () => {
  const policy = SQLITE_HELD_TOPICS.canSubscribe;
  expect(appHeldTopicProgram(APP, moduleName, policy)).toEqual({
    module: moduleName,
    filter: true,
  });
  expect(appHeldTopicProgram(APP, moduleName, () => true)?.filter).toBe(false);
  expect(appHeldTopicProgram(APP, undefined, policy)).toBeUndefined();
  const custom = { ...APP, topicMap: { ...APP.topicMap } };
  expect(appHeldTopicProgram(custom, moduleName, policy)).toBeUndefined();
});

async function seed(db: Parameters<typeof run>[0]) {
  for (const statement of [
    sql`CREATE TABLE sync_engine_mutations (deleted_at TEXT, waits_until TEXT)`,
    sql`CREATE TABLE spaces (id TEXT, ended_at TEXT, deleted_at TEXT)`,
    sql`CREATE TABLE spaces_users (space_id TEXT, user_id TEXT, deleted_at TEXT)`,
    sql`CREATE TABLE profile (id TEXT, deleted_at TEXT)`,
    sql`CREATE TABLE profile_details (owner_id TEXT, deleted_at TEXT)`,
    sql`INSERT INTO spaces VALUES ('one', NULL, NULL), ('over', 'ended', NULL)`,
    sql`INSERT INTO spaces_users VALUES ('one','me',NULL),('one','peer',NULL),('over','me',NULL),('removed','me','deleted')`,
    sql`INSERT INTO profile VALUES ('peer',NULL),('me',NULL)`,
    sql`INSERT INTO profile_details VALUES ('me',NULL), ('peer',NULL)`,
  ])
    await db.run(statement);
}

test('the production program respects cross-table grants and returns only affected topics', async () => {
  const harness = await harnessClientEnv();
  try {
    const db = await harness.env.openSqlClient();
    await seed(db);
    expect(await db.transaction((tx) => run(tx, input))).toEqual({
      pending: false,
      updates: [['room:one'], ['room:one', 'user:me'], ['user:me']],
    });
    expect(
      await db.transaction((tx) =>
        run(tx, { ...input, filter: false, tables: ['profile_details'] })
      )
    ).toEqual({
      pending: false,
      updates: [['user:me', 'user:peer']],
    });
    await db.run(sql`UPDATE spaces SET ended_at = 'done'`);
    await db.run(sql`DROP TABLE profile_details`);
    const changed = { ...input, changed: ['spaces'], cached: input.tables };
    expect(await db.transaction((tx) => run(tx, changed))).toEqual({
      pending: false,
      updates: [[], ['user:me'], null],
    });
    await db.run(sql`INSERT INTO sync_engine_mutations VALUES (NULL, NULL)`);
    expect(await db.transaction((tx) => run(tx, input))).toEqual({
      pending: true,
    });
  } finally {
    await harness.dispose();
  }
});

test('cold and warm startup use the same shipped program as subscription refresh and revocation', async () => {
  const harness = await harnessClientEnv();
  try {
    const db = await harness.env.openSqlClient();
    const targetVersion = getLocalSchemaTargetVersion();
    const migrate = () =>
      db.transaction((tx) =>
        run(tx, {
          clientId: 'device',
          identity: {
            actorId: 'me',
            deviceId: 'device',
            accountId: 'me',
            isAnon: false,
          },
          gamesLoaded: false,
          nowIso: '2026-01-01T00:00:00.000Z',
          work: { kind: 'schema', action: 'migrate', targetVersion },
        })
      );
    const expected = { action: 'migrate', outcome: 'applied', targetVersion };
    expect(await migrate()).toMatchObject(expected);
    await db.run(sql`INSERT INTO profile(id) VALUES ('peer'),('me')`);
    await db.run(
      sql`INSERT INTO spaces(id,host_account_id) VALUES ('room','peer')`
    );
    await db.run(
      sql`INSERT INTO spaces_users(id,space_id,user_id) VALUES ('link','room','me')`
    );
    expect(await migrate()).toMatchObject(expected);
    expect(await db.transaction((tx) => run(tx, input))).toEqual({
      pending: false,
      updates: [['room:room'], ['room:room', 'user:me'], []],
    });
    await db.run(
      sql`UPDATE spaces_users SET deleted_at = 'now' WHERE id='link'`
    );
    expect(
      await db.transaction((tx) =>
        run(tx, { ...input, changed: ['spaces_users'], cached: input.tables })
      )
    ).toEqual({
      pending: false,
      updates: [[], ['user:me'], null],
    });
  } finally {
    await harness.dispose();
  }
});

test('the SQLite watch program returns a validated cursor and keeps stored history intact', () => {
  const project = watchProjection('attempt-summary');
  const row = {
    id: 'saved',
    history: JSON.stringify({
      cursor: 87,
      hintsUsed: 2,
      entries: Array.from({ length: 300 }, (_, i) => ({
        action: i ? 'a' : null,
        state: String(i),
      })),
    }),
  };
  const summary = project?.(row);
  expect(summary).toEqual({
    id: 'saved',
    history: JSON.stringify({
      entries: [{ action: null, state: '87' }],
      cursor: 0,
      hintsUsed: 2,
    }),
  });
  expect(row.history.length).toBeGreaterThan(4096);
  expect(watchProjection('unknown')).toBeUndefined();
});

test('prepare preloads held-topics and replay modules outside a SQLite transaction', async () => {
  await expect(
    prepare({ kind: 'prepare', target: 'base' })
  ).resolves.toBeUndefined();
  await expect(
    prepare({ kind: 'prepare', target: 'held-topics' })
  ).resolves.toBeUndefined();
  await expect(
    prepare({ kind: 'prepare', target: 'replay', gamesLoaded: false })
  ).resolves.toBeUndefined();
});
