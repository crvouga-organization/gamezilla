import { expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { SPACES_TOPIC_MAP } from '@product/spaces-shared/topic-map';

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
    await db.run(
      sql`CREATE TABLE spaces_users (space_id TEXT, user_id TEXT, joined BOOLEAN, participation_revision INTEGER)`
    );
    await db.run(
      sql`CREATE TABLE friends_friendships (user_low TEXT, user_high TEXT, deleted_at TEXT)`
    );
    await db.run(sql`INSERT INTO spaces VALUES ('Trip', 'ada', 'ada')`);
    await db.run(
      sql`INSERT INTO spaces_users VALUES ('Trip', 'ben', ${true}, 0), ('Trip', ${null}, ${false}, 1)`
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

test('a space reaches behind bookmarks only once its host is erased', () => {
  const { reachesBehindBookmarks } = SPACES_TOPIC_MAP.spaces;
  const space = { id: 'Trip', host_member_id: 'ada', host_account_id: 'ada' };
  expect(reachesBehindBookmarks(space)).toBe(false);
  expect(
    reachesBehindBookmarks({ ...space, stopped_at: '2026-10-19T00:00:00.000Z' })
  ).toBe(false);
  expect(reachesBehindBookmarks({ ...space, host_account_id: null })).toBe(
    false
  );
  expect(
    reachesBehindBookmarks({
      ...space,
      host_account_id: null,
      host_member_id: null,
    })
  ).toBe(true);
});

test('a membership reaches behind bookmarks only once its guest is erased', () => {
  const { reachesBehindBookmarks } = SPACES_TOPIC_MAP.spaces_users;
  expect(reachesBehindBookmarks({ space_id: 'Trip', user_id: 'ben' })).toBe(
    false
  );
  expect(reachesBehindBookmarks({ space_id: 'Trip', user_id: null })).toBe(
    true
  );
});
