import { describe, expect, test } from 'bun:test';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { createOnlineSpaceHostsRunner } from '@libs/spaces-server-ts/online-space-hosts-runner';
import {
  createRecommendedSpacesRunner,
  recommendedSpacesRunner,
} from '@libs/spaces-server-ts/recommended-spaces-runner';
import { spaceUserEntityId } from '@libs/spaces-shared-ts/participation-ids';
import type { RecommendedSpace } from '@libs/spaces-shared-ts/recommended-spaces-query';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { retypeSql, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { isComputedResult } from '@pkgs/sync-engine-shared-ts/result-query';

const NOW = '2026-12-11T08:00:00.000Z';
const VIEWER = 'viewer-account';
const STRANGER = 'stranger-account';
const FRIEND = 'friend-account';

async function openWorld(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await reconcileSqliteSchema(
    db,
    registerTables([...SPACES_TABLES, ...FRIENDS_TABLES, ...PROFILE_TABLES])
  );
  for (const id of [STRANGER, FRIEND]) {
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
          db.query(retypeSql<Record<string, unknown>>(statement)),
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
  test('a private space hosted by a stranger is not recommended', async () => {
    const db = await openWorld();
    await seedSpace(db, { id: 'open', host: STRANGER, visibility: 'public' });
    await seedSpace(db, {
      id: 'closed',
      host: STRANGER,
      visibility: 'private',
    });
    await seedSpace(db, { id: 'friends', host: FRIEND, visibility: 'private' });
    await seedSpace(db, {
      id: 'invited',
      host: STRANGER,
      visibility: 'private',
    });
    await seedMember(db, 'invited', VIEWER, false);
    expect(await recommendedIds(db)).toEqual(['friends', 'invited', 'open']);
  });
});

async function withJoinedFriend(
  presence: 'friends' | 'everyone',
  privateAccount = false
) {
  const db = await openWorld();
  await seedSpace(db, { id: 'open', host: STRANGER, visibility: 'public' });
  await seedMember(db, 'open', STRANGER, true);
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
  await seedSpace(db, { id: 'open', host: STRANGER, visibility: 'public' });
  const before = await recommended(db);
  expect(before).toMatchObject([{ spaceId: 'open', hostLocationLabel: null }]);
  for (const id of [VIEWER, STRANGER]) {
    await db.run(sql`
      INSERT INTO profile_details (id, owner_id, city, created_at, updated_at)
      VALUES (${id}, ${id}, ${'Austin'}, ${NOW}, ${NOW})
    `);
  }
  await db.run(sql`
    INSERT INTO profile_privacy_settings (
      id, owner_id, location_visibility, created_at, updated_at
    ) VALUES (${STRANGER}, ${STRANGER}, ${'city'}, ${NOW}, ${NOW})
  `);
  expect(await recommended(db)).toEqual(before);
});

describe('recommended spaces name the host by account, not by device', () => {
  test('a space is offered with its host account and username', async () => {
    const db = await openWorld();
    await seedSpace(db, { id: 'open', host: STRANGER, visibility: 'public' });
    expect(await recommended(db)).toMatchObject([
      { spaceId: 'open', hostId: STRANGER, hostUsername: STRANGER },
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
      ) VALUES (${'block'}, ${STRANGER}, ${VIEWER}, ${NOW}, ${NOW}, ${null})
    `);
    await seedSpace(db, { id: 'own', host: VIEWER, visibility: 'public' });
    await seedSpace(db, {
      id: 'blocked',
      host: STRANGER,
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
        db.query(retypeSql<Record<string, unknown>>(statement)),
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
  await seedSpace(db, { id: 'offline', host: STRANGER, visibility: 'public' });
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
    host: STRANGER,
    visibility: 'private',
  });
  await seedSpace(db, {
    id: 'stranger-public-online',
    host: STRANGER,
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

test('recommendedSpaces and onlineSpaceHosts use batch hasAuthorities in one call instead of per-space probes', async () => {
  const db = await openWorld();
  for (let i = 0; i < 12; i += 1) {
    await seedSpace(db, {
      id: `space-${String(i).padStart(2, '0')}`,
      host: STRANGER,
      visibility: 'public',
    });
  }
  const batchCalls: (readonly string[])[] = [];
  let singleCalls = 0;
  const rooms = {
    hasAuthority: async () => {
      singleCalls += 1;
      return false;
    },
    hasAuthorities: async (topics: readonly string[]) => {
      batchCalls.push(topics);
      return new Set(['space:space-01', 'space:space-05']);
    },
  };

  const rec = await createRecommendedSpacesRunner(rooms).run(queryCtx(db), {
    limit: 6,
  });
  const recSpaces = (isComputedResult(rec) ? rec.value : rec).spaces;
  expect(recSpaces.map((s) => s.spaceId).sort()).toEqual([
    'space-01',
    'space-05',
  ]);
  expect(batchCalls).toHaveLength(1);
  expect(singleCalls).toBe(0);

  const hosts = await createOnlineSpaceHostsRunner(rooms).run(
    queryCtx(db, Date.parse(NOW) + 10_000),
    {
      spaceIds: Array.from(
        { length: 12 },
        (_, i) => `space-${String(i).padStart(2, '0')}`
      ),
    }
  );
  const hostIds = (isComputedResult(hosts) ? hosts.value : hosts).spaceIds;
  expect([...hostIds].sort()).toEqual(['space-01', 'space-05']);
  expect(batchCalls).toHaveLength(2);
  expect(singleCalls).toBe(0);
});

test('recommendedSpaces stops probing fallback hasAuthority once limit online spaces are found', async () => {
  const db = await openWorld();
  for (let i = 0; i < 10; i += 1) {
    await seedSpace(db, {
      id: `space-${String(i).padStart(2, '0')}`,
      host: STRANGER,
      visibility: 'public',
    });
  }
  const probed: string[] = [];
  const runner = createRecommendedSpacesRunner({
    hasAuthority: async (topic) => {
      probed.push(topic);
      return true;
    },
  });
  const result = await runner.run(queryCtx(db), { limit: 3 });
  const { spaces } = isComputedResult(result) ? result.value : result;
  expect(spaces).toHaveLength(3);
  expect(probed).toHaveLength(3);
});
