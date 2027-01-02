import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { Sql } from '@platform/sql-shared/sql';
import { isComputedResult } from '@platform/sync-engine-shared/result-query';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { createOnlineSpaceHostsRunner } from '@product/spaces-server/online-space-hosts-runner';
import {
  createRecommendedSpacesRunner,
  recommendedSpacesRunner,
} from '@product/spaces-server/recommended-spaces-runner';
import type { RecommendedSpace } from '@product/spaces-shared/recommended-spaces-query';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const NOW = '2026-12-11T08:00:00.000Z';
const VIEWER = 'viewer-account';
const KNOWN = 'known-account';
const STRANGER = 'stranger-account';
const FRIEND = 'friend-account';

async function openWorld(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await reconcileSqliteSchema(
    db,
    registerTables([...SPACES_TABLES, ...FRIENDS_TABLES, ...PROFILE_TABLES])
  );
  for (const id of [KNOWN, STRANGER, FRIEND]) {
    await db.run(sql`
      INSERT INTO profile (id, username, created_at, updated_at, deleted_at)
      VALUES (${id}, ${id}, ${NOW}, ${NOW}, ${null})
    `);
  }
  await db.run(sql`
    INSERT INTO friends_friendships (
      id, user_low, user_high, created_at, updated_at, deleted_at
    ) VALUES (${'friendship'}, ${FRIEND}, ${VIEWER}, ${NOW}, ${NOW}, ${null})
  `);
  await seedSpace(db, { id: 'past', host: FRIEND, visibility: 'private' });
  await db.run(sql`UPDATE spaces SET stopped_at = ${NOW} WHERE id = ${'past'}`);
  for (const id of [VIEWER, KNOWN]) await seedMember(db, 'past', id, true);
  return db;
}

async function seedSpace(
  db: SqlClient,
  args: {
    readonly id: string;
    readonly host: string;
    readonly visibility: string;
  }
): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id, visibility,
      created_at, updated_at, stopped_at, ended_at, deleted_at
    ) VALUES (
      ${args.id}, ${`${args.host}-device`}, ${args.host}, ${args.host},
      ${args.visibility},
      ${NOW}, ${NOW}, ${null}, ${null}, ${null}
    )
  `);
}

async function seedMember(
  db: SqlClient,
  spaceId: string,
  userId: string,
  joined: boolean
): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces_users (
      id, space_id, user_id, created_at, updated_at, joined,
      participation_revision, deleted_at
    ) VALUES (
      ${spaceUserEntityId(spaceId, userId)}, ${spaceId}, ${userId},
      ${NOW}, ${NOW}, ${joined}, ${0}, ${null}
    )
  `);
}

async function recommended(
  db: SqlClient
): Promise<readonly RecommendedSpace[]> {
  const result = await recommendedSpacesRunner.run(
    {
      db: {
        query: (statement) =>
          db.query(Sql.retype<Record<string, unknown>>(statement)),
      },
      env: {
        actorId: VIEWER,
        deviceId: 'viewer-device',
        accountId: VIEWER,
        isAnon: false,
        now: () => new Date(NOW),
      },
    },
    { limit: 10 }
  );
  const { spaces } = isComputedResult(result) ? result.value : result;
  return spaces;
}

async function recommendedIds(db: SqlClient): Promise<readonly string[]> {
  return (await recommended(db)).map((space) => space.spaceId).sort();
}

describe('recommended spaces only offer spaces the viewer may join', () => {
  // regression: recommended-private-space-leak
  test('a private space hosted by someone else than a friend is not recommended', async () => {
    const db = await openWorld();
    await seedSpace(db, { id: 'open', host: KNOWN, visibility: 'public' });
    await seedSpace(db, {
      id: 'closed',
      host: KNOWN,
      visibility: 'private',
    });
    await seedSpace(db, { id: 'friends', host: FRIEND, visibility: 'private' });
    await seedSpace(db, {
      id: 'invited',
      host: KNOWN,
      visibility: 'private',
    });
    await seedMember(db, 'invited', VIEWER, false);
    expect(await recommendedIds(db)).toEqual(['friends', 'invited', 'open']);
  });
});

describe('recommended spaces belong to friends and people the viewer may know', () => {
  test('a space open to anyone is not offered while nobody ties its host to the viewer', async () => {
    const db = await openWorld();
    await seedSpace(db, { id: 'open', host: STRANGER, visibility: 'public' });
    expect(await recommendedIds(db)).toEqual([]);
    await db.run(sql`
      INSERT INTO friends_friendships (
        id, user_low, user_high, created_at, updated_at, deleted_at
      ) VALUES (${'common'}, ${FRIEND}, ${STRANGER}, ${NOW}, ${NOW}, ${null})
    `);
    expect(await recommendedIds(db)).toEqual(['open']);
  });

  test('a friend inside is a tie to the space of a stranger', async () => {
    const db = await openWorld();
    await seedSpace(db, { id: 'open', host: STRANGER, visibility: 'public' });
    await seedMember(db, 'open', FRIEND, true);
    expect(await recommendedIds(db)).toEqual(['open']);
  });

  test('somebody who opted out of suggestions is not suggested through a space', async () => {
    const db = await openWorld();
    await seedSpace(db, { id: 'open', host: KNOWN, visibility: 'public' });
    expect(await recommendedIds(db)).toEqual(['open']);
    await db.run(sql`
      INSERT INTO profile_privacy_settings (
        id, owner_id, discoverable_in_recommendations, created_at, updated_at
      ) VALUES (${KNOWN}, ${KNOWN}, ${false}, ${NOW}, ${NOW})
    `);
    expect(await recommendedIds(db)).toEqual([]);
  });
});

async function withJoinedFriend(
  presence: 'friends' | 'everyone',
  privateAccount = false
) {
  const db = await openWorld();
  await seedSpace(db, { id: 'open', host: KNOWN, visibility: 'public' });
  await seedMember(db, 'open', KNOWN, true);
  const hostOnly = await recommended(db);
  expect(hostOnly).toMatchObject([
    { participantCount: 1, friendsInsideCount: 0, reason: 'active_now' },
  ]);

  await seedMember(db, 'open', FRIEND, true);
  await db.run(sql`
    INSERT INTO profile_privacy_settings (
      id, owner_id, presence_visibility, account_private, created_at, updated_at
    ) VALUES (${FRIEND}, ${FRIEND}, ${presence}, ${privateAccount}, ${NOW}, ${NOW})
  `);
  expect(await recommended(db)).toMatchObject([
    {
      participantCount: 2,
      friendsInsideCount: 1,
      reason: 'friends_inside',
      score: 50,
    },
  ]);
  return { db, hostOnly };
}

test('a joined friend contributes to counts and ranking only while their presence is visible', async () => {
  const { db, hostOnly } = await withJoinedFriend('friends');
  await db.run(sql`
    UPDATE profile_privacy_settings SET presence_visibility = ${'nobody'}
    WHERE owner_id = ${FRIEND}
  `);
  expect(await recommended(db)).toEqual(hostOnly);
});

test.each([
  { presence: 'friends', privateAccount: false },
  { presence: 'everyone', privateAccount: true },
] as const)(
  'a joined member with %o stops counting when the friendship ends',
  async ({ presence, privateAccount }) => {
    const { db, hostOnly } = await withJoinedFriend(presence, privateAccount);
    await db.run(sql`
    UPDATE friends_friendships SET deleted_at = ${NOW}
    WHERE id = ${'friendship'}
  `);
    expect(await recommended(db)).toEqual(hostOnly);
  }
);

test.each([VIEWER, FRIEND])(
  'a joined friend stops counting when %s blocks the other account',
  async (blocker) => {
    const { db, hostOnly } = await withJoinedFriend('everyone');
    const blocked = blocker === VIEWER ? FRIEND : VIEWER;
    await db.run(sql`
    INSERT INTO friends_blocks (
      id, blocker_id, blocked_id, created_at, updated_at, deleted_at
    ) VALUES (${'block'}, ${blocker}, ${blocked}, ${NOW}, ${NOW}, ${null})
  `);
    expect(await recommended(db)).toEqual(hostOnly);
  }
);

test('matching cities never affect a space recommendation or reveal the host location', async () => {
  const db = await openWorld();
  await seedSpace(db, { id: 'open', host: KNOWN, visibility: 'public' });
  const before = await recommended(db);
  expect(before).toMatchObject([{ spaceId: 'open', hostLocationLabel: null }]);
  for (const id of [VIEWER, KNOWN]) {
    await db.run(sql`
      INSERT INTO profile_details (id, owner_id, city, created_at, updated_at)
      VALUES (${id}, ${id}, ${'Austin'}, ${NOW}, ${NOW})
    `);
  }
  await db.run(sql`
    INSERT INTO profile_privacy_settings (
      id, owner_id, location_visibility, created_at, updated_at
    ) VALUES (${KNOWN}, ${KNOWN}, ${'city'}, ${NOW}, ${NOW})
  `);
  expect(await recommended(db)).toEqual(before);
});

describe('recommended spaces name the host by account, not by device', () => {
  test('a space is offered with its host account and username', async () => {
    const db = await openWorld();
    await seedSpace(db, { id: 'open', host: KNOWN, visibility: 'public' });
    expect(await recommended(db)).toMatchObject([
      { spaceId: 'open', hostId: KNOWN, hostUsername: KNOWN },
    ]);
  });

  test('the viewer and blocked accounts are not offered as hosts', async () => {
    const db = await openWorld();
    await db.run(sql`
      INSERT INTO profile (id, username, created_at, updated_at, deleted_at)
      VALUES (${VIEWER}, ${VIEWER}, ${NOW}, ${NOW}, ${null})
    `);
    await db.run(sql`
      INSERT INTO friends_blocks (
        id, blocker_id, blocked_id, created_at, updated_at, deleted_at
      ) VALUES (${'block'}, ${KNOWN}, ${VIEWER}, ${NOW}, ${NOW}, ${null})
    `);
    await seedSpace(db, { id: 'own', host: VIEWER, visibility: 'public' });
    await seedSpace(db, {
      id: 'blocked',
      host: KNOWN,
      visibility: 'public',
    });
    await seedSpace(db, { id: 'friends', host: FRIEND, visibility: 'public' });
    expect(await recommendedIds(db)).toEqual(['friends']);
  });
});

function queryCtx(db: SqlClient, nowMs = Date.parse(NOW)) {
  return {
    db: {
      query: (statement: Sql<unknown>) =>
        db.query(Sql.retype<Record<string, unknown>>(statement)),
    },
    env: {
      actorId: VIEWER,
      deviceId: 'viewer-device',
      accountId: VIEWER,
      isAnon: false,
      now: () => new Date(nowMs),
    },
  };
}

test('recommended spaces exclude spaces whose host is offline', async () => {
  const db = await openWorld();
  await seedSpace(db, { id: 'online', host: FRIEND, visibility: 'public' });
  await seedSpace(db, { id: 'offline', host: KNOWN, visibility: 'public' });
  const runner = createRecommendedSpacesRunner({
    hasAuthority: async (topic) => topic === 'space:online',
  });
  const result = await runner.run(queryCtx(db), { limit: 10 });
  const { spaces } = isComputedResult(result) ? result.value : result;
  expect(spaces.map((space) => space.spaceId)).toEqual(['online']);
});

test('onlineSpaceHosts returns only open, joinable spaces with an online host', async () => {
  const db = await openWorld();
  await seedSpace(db, {
    id: 'friend-online',
    host: FRIEND,
    visibility: 'private',
  });
  await seedSpace(db, {
    id: 'friend-offline',
    host: FRIEND,
    visibility: 'public',
  });
  await seedSpace(db, {
    id: 'stranger-private-online',
    host: KNOWN,
    visibility: 'private',
  });
  await seedSpace(db, {
    id: 'stranger-public-online',
    host: KNOWN,
    visibility: 'public',
  });
  await seedSpace(db, {
    id: 'own-online',
    host: VIEWER,
    visibility: 'private',
  });
  const probed: string[] = [];
  const runner = createOnlineSpaceHostsRunner({
    hasAuthority: async (topic) => {
      probed.push(topic);
      return topic !== 'space:friend-offline';
    },
  });
  const result = await runner.run(queryCtx(db, Date.parse(NOW) + 10_000), {
    spaceIds: [
      'friend-online',
      'friend-offline',
      'stranger-private-online',
      'stranger-public-online',
      'own-online',
    ],
  });
  const { spaceIds } = isComputedResult(result) ? result.value : result;
  expect([...spaceIds].sort()).toEqual([
    'friend-online',
    'own-online',
    'stranger-public-online',
  ]);
  expect(probed).not.toContain('space:stranger-private-online');
});

test('recommendedSpaces uses batch onlineAuthorities with limit and stops early on per-space fallback', async () => {
  const db = await openWorld();
  for (let index = 0; index < 10; index += 1) {
    await seedSpace(db, {
      id: `space-${String(index).padStart(2, '0')}`,
      host: KNOWN,
      visibility: 'public',
    });
  }

  let batchCalls = 0;
  let batchLimit: number | undefined;
  let singleCalls = 0;
  const batchedRunner = createRecommendedSpacesRunner({
    hasAuthority: async () => {
      singleCalls += 1;
      return false;
    },
    onlineAuthorities: async (topics, options) => {
      batchCalls += 1;
      batchLimit = options?.limit;
      return new Set(topics.slice(0, 2));
    },
  });
  const batched = await batchedRunner.run(queryCtx(db), { limit: 2 });
  const batchedSpaces = isComputedResult(batched)
    ? batched.value.spaces
    : batched.spaces;
  expect(batchedSpaces).toHaveLength(2);
  expect(batchCalls).toBe(1);
  expect(batchLimit).toBe(2);
  expect(singleCalls).toBe(0);

  const fallbackProbed: string[] = [];
  const fallbackRunner = createRecommendedSpacesRunner({
    hasAuthority: async (topic) => {
      fallbackProbed.push(topic);
      return true;
    },
  });
  const fallback = await fallbackRunner.run(queryCtx(db), { limit: 3 });
  const fallbackSpaces = isComputedResult(fallback)
    ? fallback.value.spaces
    : fallback.spaces;
  expect(fallbackSpaces).toHaveLength(3);
  expect(fallbackProbed).toHaveLength(3);
});

async function openAmongAbandoned(args: {
  readonly abandoned: number;
  readonly open: readonly string[];
  readonly limit: number;
}): Promise<readonly string[]> {
  const db = await openWorld();
  for (let index = 0; index < args.abandoned; index += 1) {
    await seedSpace(db, {
      id: `abandoned-${String(index).padStart(3, '0')}`,
      host: KNOWN,
      visibility: 'public',
    });
  }
  for (const id of args.open)
    await seedSpace(db, { id, host: KNOWN, visibility: 'public' });
  const runner = createRecommendedSpacesRunner({
    hasAuthority: async (topic) => args.open.includes(topic.slice(6)),
  });
  const result = await runner.run(queryCtx(db), { limit: args.limit });
  const { spaces } = isComputedResult(result) ? result.value : result;
  return spaces.map((space) => space.spaceId);
}

// regression: abandoned-spaces-hide-open-ones
test('open spaces are recommended past more abandoned ones than used to be read', async () => {
  expect(
    await openAmongAbandoned({ abandoned: 60, open: ['open-a'], limit: 10 })
  ).toEqual(['open-a']);
});

test('every candidate is asked when some of the best ones are closed', async () => {
  const open = ['open-a', 'open-b', 'open-c'];
  expect(await openAmongAbandoned({ abandoned: 5, open, limit: 3 })).toEqual(
    open
  );
});

test('onlineSpaceHosts batches non-connecting space checks through onlineAuthorities', async () => {
  const db = await openWorld();
  await seedSpace(db, { id: 'recent', host: FRIEND, visibility: 'public' });
  await seedSpace(db, { id: 'older-a', host: FRIEND, visibility: 'public' });
  await seedSpace(db, { id: 'older-b', host: KNOWN, visibility: 'public' });
  await db.run(sql`
    UPDATE spaces SET created_at = ${'2026-12-11T07:59:00.000Z'}
    WHERE id IN (${'older-a'}, ${'older-b'})
  `);

  const batchArgs: string[][] = [];
  let singleCalls = 0;
  const runner = createOnlineSpaceHostsRunner({
    hasAuthority: async () => {
      singleCalls += 1;
      return false;
    },
    onlineAuthorities: async (topics) => {
      batchArgs.push([...topics]);
      return new Set(['space:older-a']);
    },
  });
  const result = await runner.run(queryCtx(db, Date.parse(NOW) + 1_000), {
    spaceIds: ['recent', 'older-a', 'older-b'],
  });
  const { spaceIds } = isComputedResult(result) ? result.value : result;
  expect([...spaceIds].sort()).toEqual(['older-a', 'recent']);
  expect(singleCalls).toBe(0);
  expect(batchArgs).toEqual([['space:older-a', 'space:older-b']]);
});
