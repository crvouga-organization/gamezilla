import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { changesBehindReader } from '@platform/sync-engine-server/bookmarked-query';
import { runQuery } from '@platform/sync-engine-server/run-query';
import {
  type Bookmark,
  NO_BOOKMARK_YET,
  readBookmarkToken,
  tokenNaming,
} from '@platform/sync-engine-shared/bookmark';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { mySpaceUsers } from '@product/spaces-shared/my-space-users-query';
import { mySpaces } from '@product/spaces-shared/my-spaces-query';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const STOPPED = '2026-11-01T00:00:00.000Z';
const LISTS = queryRegistry([mySpaces, mySpaceUsers]);
const ENV = {
  actorId: 'ada',
  deviceId: 'phone',
  accountId: 'ada',
  isAnon: false,
  now: () => new Date('2026-12-01T00:00:00.000Z'),
};

type Space = {
  readonly id: string;
  readonly host: string | null;
  readonly hostAccount?: string | null;
  readonly guest?: string | null;
  readonly cameIn?: boolean;
  readonly stopped?: boolean;
};

async function open(spaces: readonly Space[]) {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...SPACES_TABLES, ...FRIENDS_TABLES, syncEngineTopicSeq])
  );
  await db.run(sql`INSERT INTO friends_friendships (id, user_low, user_high)
    VALUES ('ada-eve', 'ada', 'eve')`);
  await Promise.all(spaces.map((space) => addSpace(db, space)));
  return Object.assign(db, { [Symbol.asyncDispose]: () => db.disconnect() });
}

async function addSpace(db: SqlClient, space: Space) {
  const { cameIn = true, guest = 'guest', host, id, stopped = false } = space;
  const { hostAccount = host } = space;
  await db.run(sql`INSERT INTO spaces
    (id, title, host_id, host_member_id, host_account_id, stopped_at)
    VALUES (${id}, ${id}, 'device', ${host}, ${hostAccount}, ${stopped ? STOPPED : null})`);
  await db.run(sql`INSERT INTO spaces_users
    (id, space_id, user_id, joined, participation_revision)
    VALUES (${`guest-of-${id}`}, ${id}, ${guest}, ${cameIn}, ${0})`);
}

const stop = (db: SqlClient, id: string) =>
  db.run(sql`UPDATE spaces SET stopped_at = ${STOPPED} WHERE id = ${id}`);

async function ask(
  db: SqlClient,
  list: 'mySpaces' | 'mySpaceUsers',
  bookmark = NO_BOOKMARK_YET
) {
  const answer = await runQuery(
    {
      db,
      registry: LISTS,
      auth: ENV,
      nextCheckpoint: () => '1',
      changesBehindBookmarks: changesBehindReader(db, ENV.actorId),
    },
    { name: list, params: {}, bookmark }
  );
  if (answer.status !== 'ok' || !('tables' in answer))
    throw new Error(`${list} was not answered: ${answer.status}`);
  const [rows = []] = Object.values(answer.tables);
  const column = list === 'mySpaces' ? 'id' : 'space_id';
  return {
    bookmark: answer.bookmark,
    spaces: rows.map((row) => String(row[column])).sort(),
  };
}

async function told(
  db: SqlClient,
  options: { readonly naming: readonly string[]; readonly meanwhile?: string }
) {
  const answers = ['mySpaces', 'mySpaceUsers'] as const;
  const held = await Promise.all(answers.map((list) => ask(db, list)));
  if (options.meanwhile !== undefined) await stop(db, options.meanwhile);
  const [spaces, users] = await Promise.all(
    answers.map((list, index) =>
      ask(db, list, tokenNaming(held[index]?.bookmark ?? '', options.naming))
    )
  );
  return { spaces: spaces?.spaces, users: users?.spaces };
}

const LIVE: Space = { id: 'live', host: 'ada' };
const JOINED: Space = { id: 'joined', host: 'zoe', guest: 'ada' };
const WITH_FRIEND: Space = { id: 'with-friend', host: 'eve' };
const LONG_STOPPED: Space = { id: 'long-stopped', host: 'ada', stopped: true };
const OF_STRANGERS: Space = { id: 'of-strangers', host: 'zoe' };

test('only live spaces are told again, and those stopped long ago stay behind the bookmark', async () => {
  await using db = await open([LIVE, JOINED, WITH_FRIEND, LONG_STOPPED]);
  expect((await ask(db, 'mySpaces')).spaces).toContain('long-stopped');
  expect((await ask(db, 'mySpaceUsers')).spaces).toContain('long-stopped');
  expect(await told(db, { naming: ['live', 'joined', 'with-friend'] })).toEqual(
    {
      spaces: ['joined', 'live', 'with-friend'],
      users: ['joined', 'live'],
    }
  );
});

test.each(['live', 'joined'])(
  'a space a person still believes to be live is told once it stopped (%s)',
  async (space) => {
    await using db = await open([LIVE, JOINED, WITH_FRIEND]);
    const { spaces, users } = await told(db, {
      naming: ['live', 'joined', 'with-friend'],
      meanwhile: space,
    });
    expect(spaces).toContain(space);
    expect(users).toContain(space);
  }
);

test('the space of a friend is told once it stopped', async () => {
  await using db = await open([WITH_FRIEND]);
  const { spaces } = await told(db, {
    naming: ['with-friend'],
    meanwhile: 'with-friend',
  });
  expect(spaces).toEqual(['with-friend']);
});

test('naming the space of strangers tells nothing about it', async () => {
  await using db = await open([LIVE, OF_STRANGERS]);
  expect(await told(db, { naming: ['of-strangers'] })).toEqual({
    spaces: ['live'],
    users: ['live'],
  });
});

test.each(['mySpaces', 'mySpaceUsers'] as const)(
  'a device that believes every space to be live is told what a new device is told (%s)',
  async (list) => {
    const spaces: readonly Space[] = [
      { id: 'as-member', host: 'ada', hostAccount: null },
      { id: 'as-account', host: null, hostAccount: 'ada' },
      { id: 'as-guest', host: 'zoe', guest: 'ada', cameIn: false },
      { id: 'friend-as-member', host: 'eve', hostAccount: null },
      { id: 'friend-as-account', host: null, hostAccount: 'eve' },
      { id: 'friend-came-in', host: 'zoe', guest: 'eve' },
      { id: 'friend-only-asked', host: 'zoe', guest: 'eve', cameIn: false },
      OF_STRANGERS,
    ];
    await using db = await open(
      spaces.flatMap((space) => [
        space,
        { ...space, id: `old-${space.id}`, stopped: true },
      ])
    );
    const everything = await ask(db, list);
    const naming = spaces.flatMap(({ id }) => [id, `old-${id}`]);
    const again = await ask(
      db,
      list,
      tokenNaming(everything.bookmark ?? '', naming)
    );
    expect(again.spaces).toEqual(everything.spaces);
    expect(everything.spaces).toContain('old-as-guest');
    expect(everything.spaces).not.toContain('friend-only-asked');
  }
);

test('somebody with more old spaces than a list holds still gets a bookmark', async () => {
  const old = Array.from({ length: 220 }, (_, index) => ({
    ...LONG_STOPPED,
    id: `old-${String(index)}`,
  }));
  await using db = await open([LIVE, ...old]);
  const { bookmark = '', spaces } = await ask(db, 'mySpaces');
  expect(spaces).toHaveLength(200);
  expect(readBookmarkToken(bookmark)).not.toBeNull();
  expect(await told(db, { naming: ['live'] })).toEqual({
    spaces: ['live'],
    users: ['live'],
  });
});

test('from a bookmark the spaces somebody hosts are looked up among live ones only', async () => {
  await using db = await open([LIVE, LONG_STOPPED]);
  const bookmark: Bookmark = {
    mark: 'live-spaces-known',
    open: ['live'],
    changedBehind: false,
  };
  const steps: string[] = [];
  const query = async (statement: Sql<unknown>) => {
    const plan = await db.query(
      sql<{ detail: string }>`EXPLAIN QUERY PLAN ${statement}`
    );
    steps.push(...plan.map((step) => step.detail));
    return [];
  };
  await mySpaces.run({ db: { query }, env: ENV, bookmark }, {});
  await mySpaceUsers.run({ db: { query }, env: ENV, bookmark }, {});
  for (const host of ['host_member_id', 'host_account_id'])
    expect(
      steps.filter((step) =>
        step.includes(`(${host}=? AND stopped_at=? AND ended_at=?)`)
      ).length
    ).toBeGreaterThanOrEqual(2);
});
