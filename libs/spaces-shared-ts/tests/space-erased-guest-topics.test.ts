import { expect, test } from 'bun:test';
import { SPACES_TOPIC_MAP } from '@libs/spaces-shared-ts/topic-map';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

const ctx = {
  actorId: 'ada',
  deviceId: 'phone',
  accountId: 'ada',
  isAnon: false,
};

test('stopping a space tells its guests, and a guest who deleted the account is nobody to tell', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await db.run(
      sql`CREATE TABLE spaces (id TEXT, host_member_id TEXT, host_account_id TEXT)`
    );
    await db.run(sql`CREATE TABLE spaces_users (space_id TEXT, user_id TEXT)`);
    await db.run(
      sql`CREATE TABLE friends_friendships (user_low TEXT, user_high TEXT, deleted_at TEXT)`
    );
    await db.run(sql`INSERT INTO spaces VALUES ('Trip', 'ada', 'ada')`);
    await db.run(
      sql`INSERT INTO spaces_users VALUES ('Trip', 'ben'), ('Trip', ${null})`
    );
    const row = {
      id: 'Trip',
      host_member_id: 'ada',
      host_account_id: 'ada',
      ended_at: '2026-10-19T00:00:00.000Z',
    };
    const topics = await SPACES_TOPIC_MAP.spaces.topics(row, ctx, db);
    expect([...topics].sort()).toEqual(['room:Trip', 'user:ada', 'user:ben']);
  } finally {
    await db.disconnect();
  }
});
