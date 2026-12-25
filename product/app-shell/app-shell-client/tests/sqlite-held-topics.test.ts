import { expect, test } from 'bun:test';
import { raw } from '@platform/sql-shared/sql';
import { appHeldTopicProgram } from '@product/app-env-client/create-client-pubsub';
import { run } from '@product/app-shell-client/sqlite-merge-program';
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
    'CREATE TABLE sync_engine_mutations (deleted_at TEXT)',
    'CREATE TABLE spaces (id TEXT, ended_at TEXT, deleted_at TEXT)',
    'CREATE TABLE spaces_users (space_id TEXT, user_id TEXT, deleted_at TEXT)',
    'CREATE TABLE profile (id TEXT, deleted_at TEXT)',
    'CREATE TABLE profile_details (owner_id TEXT, deleted_at TEXT)',
    "INSERT INTO spaces VALUES ('one', NULL, NULL), ('over', 'ended', NULL)",
    "INSERT INTO spaces_users VALUES ('one','me',NULL),('one','peer',NULL),('over','me',NULL),('removed','me','deleted')",
    "INSERT INTO profile VALUES ('peer',NULL),('me',NULL)",
    "INSERT INTO profile_details VALUES ('me',NULL), ('peer',NULL)",
  ])
    await db.run(raw(statement));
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
    await db.run(raw("UPDATE spaces SET ended_at = 'done'"));
    await db.run(raw('DROP TABLE profile_details'));
    const changed = { ...input, changed: ['spaces'], cached: input.tables };
    expect(await db.transaction((tx) => run(tx, changed))).toEqual({
      pending: false,
      updates: [[], ['user:me'], null],
    });
    await db.run(raw('INSERT INTO sync_engine_mutations VALUES (NULL)'));
    expect(await db.transaction((tx) => run(tx, input))).toEqual({
      pending: true,
    });
  } finally {
    await harness.dispose();
  }
});
