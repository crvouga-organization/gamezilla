import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { Sql } from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { isComputedResult } from '@platform/sync-engine-shared/result-query';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { recommendedSpacesRunner } from '@product/spaces-server/recommended-spaces-runner';
import { spaceByLink } from '@product/spaces-shared/space-queries';
import { setSpaceDiscoverableMutation } from '@product/spaces-shared/space-settings-mutations';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';

const NOW = '2026-12-22T08:00:00.000Z';
const HOST = 'host-account';
const KNOWN = 'known-account';
const FRIEND = 'friend-account';
const SPACE = 'new-space';

async function openWorld(): Promise<SqlClient> {
  const db = await openConformanceDb([...SPACE_TABLES, ...PROFILE_TABLES]);
  await db.run(sql`
    INSERT INTO profile (id, username, created_at, updated_at, deleted_at)
    VALUES (${HOST}, ${HOST}, ${NOW}, ${NOW}, ${null})
  `);
  await db.run(sql`
    INSERT INTO friends_friendships (
      id, user_low, user_high, created_at, updated_at, deleted_at
    ) VALUES (${'friendship'}, ${FRIEND}, ${HOST}, ${NOW}, ${NOW}, ${null})
  `);
  await db.run(sql`
    INSERT INTO friends_friendships (
      id, user_low, user_high, created_at, updated_at, deleted_at
    ) VALUES (${'common'}, ${FRIEND}, ${KNOWN}, ${NOW}, ${NOW}, ${null})
  `);
  return db;
}

function envFor(person: string): MutationEnv {
  let ids = 0;
  return {
    actorId: person,
    deviceId: `${person}-device`,
    accountId: person,
    isAnon: false,
    now: () => new Date(NOW),
    serverNow: () => new Date(NOW),
    createId: () => `${person}-${String((ids += 1))}`,
  };
}

async function start(db: SqlClient, spaceId = SPACE): Promise<void> {
  const env = envFor(HOST);
  const { tx } = wrapMutationDb(db, env);
  await startSpaceMutation.run({ tx, env }, { spaceId });
}

async function letAnyoneFind(
  db: SqlClient,
  person: string,
  discoverable: boolean
): Promise<void> {
  const env = envFor(person);
  const { tx } = wrapMutationDb(db, env);
  await setSpaceDiscoverableMutation.run(
    { tx, env },
    { spaceId: SPACE, discoverable }
  );
}

function readAs(db: SqlClient, viewer: string) {
  return {
    db: {
      query: (statement: Sql<unknown>) =>
        db.query(Sql.retype<Record<string, unknown>>(statement)),
    },
    env: {
      actorId: viewer,
      deviceId: `${viewer}-device`,
      accountId: viewer,
      isAnon: false,
      now: () => new Date(NOW),
    },
  };
}

async function discovered(
  db: SqlClient,
  viewer: string
): Promise<readonly string[]> {
  const result = await recommendedSpacesRunner.run(readAs(db, viewer), {
    limit: 10,
  });
  const { spaces } = isComputedResult(result) ? result.value : result;
  return spaces.map((space) => space.spaceId);
}

test('a new space is not listed to friends of friends, and its link still opens it', async () => {
  const db = await openWorld();
  await start(db);
  expect(await discovered(db, KNOWN)).toEqual([]);
  const byLink = await spaceByLink.run(readAs(db, KNOWN), {
    spaceId: SPACE,
  });
  expect(byLink['spaces']?.map((space) => space['id'])).toEqual([SPACE]);
});

test('friends of the host still see a new space', async () => {
  const db = await openWorld();
  await start(db);
  expect(await discovered(db, FRIEND)).toEqual([SPACE]);
});

test('the host shows the space to likely friends and takes it off again', async () => {
  const db = await openWorld();
  await start(db);
  await letAnyoneFind(db, HOST, true);
  expect(await discovered(db, KNOWN)).toEqual([SPACE]);
  await letAnyoneFind(db, HOST, false);
  expect(await discovered(db, KNOWN)).toEqual([]);
});

test('nobody but the host can list the space', async () => {
  const db = await openWorld();
  await start(db);
  await expect(letAnyoneFind(db, KNOWN, true)).rejects.toThrow(
    'Only the host can change who finds this space.'
  );
  expect(await discovered(db, KNOWN)).toEqual([]);
});

test('a space started before the choice existed keeps its place', async () => {
  const db = await openWorld();
  await start(db);
  await db.run(
    sql`UPDATE spaces SET discoverable = ${null} WHERE id = ${SPACE}`
  );
  expect(await discovered(db, KNOWN)).toEqual([SPACE]);
});

test('spaces that are not listed never crowd out the ones that are', async () => {
  const db = await openWorld();
  await start(db);
  await letAnyoneFind(db, HOST, true);
  for (let index = 0; index < 45; index += 1)
    await db.run(sql`
      INSERT INTO spaces (
        id, host_id, host_member_id, host_account_id, visibility, discoverable,
        created_at, updated_at
      ) VALUES (
        ${`unlisted-${String(index)}`}, ${'d'}, ${HOST}, ${HOST}, ${'public'},
        ${false}, ${NOW}, ${'2026-12-22T09:00:00.000Z'}
      )
    `);
  expect(await discovered(db, KNOWN)).toEqual([SPACE]);
});
