import { expect, test } from 'bun:test';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql, { Sql } from '@platform/sql-shared/sql';
import { mySpaceUsers } from '@product/spaces-shared/my-space-users-query';

const SPACES = 30;
const MEMBERS_PER_SPACE = 3;
const ROWS = SPACES * MEMBERS_PER_SPACE;

async function countingDatabase(): Promise<{
  readonly client: SqlClientImplEmulatesPostgres;
  readonly reads: () => number;
}> {
  const client = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    installSqliteCompat: false,
  });
  const db = client.rawDb;
  let reads = 0;
  db.registerFunction({
    name: 'counted_read',
    args: ['text'],
    returns: 'boolean',
    fn: () => {
      reads += 1;
      return true;
    },
  });
  await client.run(
    sql`CREATE TABLE friends_blocks (blocker_id text, blocked_id text, deleted_at text)`
  );
  await client.run(
    sql`CREATE TABLE spaces (id text PRIMARY KEY, host_member_id text, host_account_id text, stopped_at text, ended_at text, deleted_at text)`
  );
  await client.run(
    sql`CREATE TABLE friends_friendships (user_low text, user_high text, deleted_at text)`
  );
  await client.run(
    sql`CREATE TABLE spaces_users_rows (id text PRIMARY KEY, space_id text, user_id text, created_at text, created_by_account_id text, joined boolean, participation_revision integer, deleted_at text)`
  );
  await client.run(
    sql`CREATE VIEW spaces_users AS SELECT * FROM spaces_users_rows WHERE counted_read(id)`
  );
  for (let space = 0; space < SPACES; space++) {
    await client.run(
      sql`INSERT INTO spaces VALUES (${`s${space}`}, ${`m${space}`}, ${`a${space}`})`
    );
    for (let seat = 0; seat < MEMBERS_PER_SPACE; seat++) {
      await client.run(
        sql`INSERT INTO spaces_users_rows VALUES (${`su${space}-${seat}`}, ${`s${space}`}, ${`m${(space + seat) % SPACES}`}, ${''}, ${null}, ${true}, ${0}, ${null})`
      );
    }
  }
  return { client, reads: () => reads };
}

// regression: my-space-users-scope-cost-grows-with-every-space
test("a person's space members are read in one pass over the memberships", async () => {
  const { client, reads } = await countingDatabase();
  try {
    const result = await mySpaceUsers.run(
      {
        db: {
          query: (query: Sql<unknown>) =>
            client.query(Sql.retype<Record<string, unknown>>(query)),
        },
        env: {
          actorId: 'm7',
          deviceId: 'device-m7',
          accountId: null,
          isAnon: true,
          now: () => new Date(0),
        },
      },
      {}
    );
    expect(
      result['spaces_users']?.map((row) => String(row['id'])).sort()
    ).toEqual(
      ['s5', 's6', 's7'].flatMap((space) =>
        [0, 1, 2].map((seat) => `su${space.slice(1)}-${seat}`)
      )
    );
    expect(reads()).toBeLessThanOrEqual(3 * ROWS);
  } finally {
    await client.disconnect();
  }
});
