import { expect, test } from 'bun:test';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql from '@platform/sql-shared/sql';
import { storedSpaceJoinScope } from '@product/spaces-shared/stored-space-join-scope';

test('a listed member is a guest only while joined, and a removed member loses admission', async () => {
  const db = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    installSqliteCompat: false,
  });
  try {
    await db.run(
      sql`CREATE TABLE friends_blocks (blocker_id text, blocked_id text, deleted_at text)`
    );
    await db.run(
      sql`CREATE TABLE spaces (id text PRIMARY KEY, host_id text, host_member_id text, host_account_id text, visibility text, deleted_at text, stopped_at text, ended_at text)`
    );
    await db.run(
      sql`CREATE TABLE spaces_users (id text PRIMARY KEY, space_id text, user_id text, joined boolean, participation_revision integer, deleted_at text)`
    );
    await db.run(
      sql`CREATE TABLE friends_friendships (id text PRIMARY KEY, user_low text, user_high text, deleted_at text)`
    );
    await db.run(
      sql`INSERT INTO spaces VALUES ('room','host','host',NULL,'private',NULL,NULL,NULL)`
    );
    await db.run(
      sql`INSERT INTO spaces_users VALUES ('room:visitor', 'room', 'visitor', false, 0, NULL)`
    );
    let queries = 0;
    const read = () =>
      storedSpaceJoinScope(
        {
          query: (statement) => {
            queries += 1;
            return db.query(statement);
          },
        },
        'room',
        { memberId: 'visitor', accountId: null, deviceId: 'device' }
      );
    const listed = await read();
    expect(queries).toBe(2);
    expect(listed?.spaceAdmission?.listed).toBe(true);
    expect(listed?.spacePresence).toBeNull();
    await db.run(sql`UPDATE spaces_users SET joined = true`);
    expect((await read())?.spacePresence).toBe('guest');
    await db.run(sql`UPDATE spaces_users SET deleted_at = 'removed'`);
    const removed = await read();
    expect(removed?.spaceAdmission?.listed).toBe(false);
    expect(removed?.spacePresence).toBeNull();
    await db.run(sql`UPDATE spaces SET stopped_at = 'stopped'`);
    expect(await read()).toBeNull();
  } finally {
    await db.disconnect();
  }
});
