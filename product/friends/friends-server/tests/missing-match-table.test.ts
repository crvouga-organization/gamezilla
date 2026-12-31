import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import {
  type ComputedResult,
  isComputedResult,
} from '@platform/sync-engine-shared/result-query';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import {
  isMissingRelation,
  rowsOrEmpty,
} from '@product/friends-server/missing-relation';
import { recommendedFriendsRunner } from '@product/friends-server/recommended-friends-runner';
import { userActivityFeedRunner } from '@product/friends-server/social-activity-runners';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { storedText } from '@product/moderation-shared/user-written';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const STAMP = '2026-10-01T00:00:00.000Z';

const spaces = defineTable({
  domain: 'spaces',
  name: 'spaces',
  columns: {
    title: 'text',
    host_id: 'text',
    host_member_id: 'text',
    host_account_id: 'text',
    visibility: 'text',
    discoverable: 'boolean',
  },
});

const spacesUsers = defineTable({
  domain: 'spaces',
  name: 'spaces_users',
  columns: {
    space_id: 'text',
    user_id: 'text',
    joined: { type: 'boolean', backfill: { sql: 'TRUE' } },
  },
});

const SOCIAL_TABLES = [
  ...BILLING_TABLES,
  ...FRIENDS_TABLES,
  ...PROFILE_TABLES,
  spaces,
  spacesUsers,
];

function plain<R>(output: R | ComputedResult<R>): R {
  return isComputedResult(output) ? output.value : output;
}

function rowStatement(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return Sql.retype<Record<string, unknown>>(statement);
}

function ctx(db: SqlClient, actorId: string): QueryCtx {
  return {
    db: { query: (statement) => db.query(rowStatement(statement)) },
    env: {
      actorId,
      deviceId: `${actorId}-device`,
      accountId: actorId,
      isAnon: false,
      now: () => new Date(STAMP),
    },
  };
}

async function insertProfile(db: SqlClient, id: string): Promise<void> {
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES (${id}, ${id}, ${id}, ${STAMP}, ${STAMP})
  `);
}

async function insertFinishedGame(db: SqlClient): Promise<void> {
  await db.run(sql`
    CREATE TABLE chess_multiplayer_games (
      id TEXT PRIMARY KEY,
      outcome TEXT,
      winners TEXT,
      white_id TEXT,
      black_id TEXT,
      red_id TEXT,
      blue_id TEXT,
      created_at TEXT,
      deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE game_finished_sessions (
      id TEXT PRIMARY KEY,
      outcome TEXT,
      winners TEXT,
      white_id TEXT,
      black_id TEXT,
      red_id TEXT,
      blue_id TEXT,
      deleted_at TEXT
    )
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (
      id, outcome, white_id, black_id, red_id, blue_id, created_at, deleted_at
    ) VALUES (
      ${'game-1'}, ${'white'}, ${'alice'}, ${'bob'}, ${null}, ${null},
      ${STAMP}, ${null}
    )
  `);
}

test('a missing match relation is recognized and other errors are not', () => {
  expect(
    isMissingRelation(
      new Error('relation "chess_multiplayer_games" does not exist')
    )
  ).toBe(true);
  expect(
    isMissingRelation(new Error('no such table: chess_multiplayer_games'))
  ).toBe(true);
  expect(isMissingRelation(new Error('syntax error'))).toBe(false);
});

test('rowsOrEmpty rethrows an error that is not a missing relation', async () => {
  const db = await openConformanceDb([...FRIENDS_TABLES]);
  await expect(
    rowsOrEmpty(
      ctx(db, 'alice').db,
      sql(['SELECT * FROM friends_friendships WHERE'])
    )
  ).rejects.toThrow();
});

test('a profile view still fails when the friends table is missing', async () => {
  const db = await openConformanceDb([...PROFILE_TABLES]);
  await insertProfile(db, 'alice');
  await expect(
    userProfileViewRunner.run(ctx(db, 'alice'), { userId: 'alice' })
  ).rejects.toThrow(/no such table/);
});

async function openDeletedBobProfile(): Promise<SqlClient> {
  const db = await openConformanceDb(SOCIAL_TABLES);
  await insertProfile(db, 'bob');
  await db.run(sql`UPDATE profile SET deleted_at = ${STAMP} WHERE id = 'bob'`);
  await db.run(sql`
    INSERT INTO profile_details (
      id, owner_id, city, country, latitude_micros, longitude_micros,
      play_style, created_at, updated_at
    ) VALUES
      ('alice-details', 'alice', NULL, NULL, 0, 0, NULL, ${STAMP}, ${STAMP}),
      ('bob-details', 'bob', 'Phoenix', 'US', 0, 1000000, 'social', ${STAMP}, ${STAMP})
  `);
  await db.run(sql`
    INSERT INTO profile_privacy_settings (
      id, owner_id, location_visibility, created_at, updated_at
    ) VALUES ('bob-privacy', 'bob', 'country', ${STAMP}, ${STAMP})
  `);
  return db;
}

function viewBob(db: SqlClient, actorId: string) {
  return userProfileViewRunner
    .run(ctx(db, actorId), { userId: 'bob' })
    .then(plain);
}

test('profile details and privacy are read independently of the profile row', async () => {
  const db = await openDeletedBobProfile();
  const publicView = await viewBob(db, 'alice');
  expect(publicView).toMatchObject({
    username: null,
    joinedAt: null,
    playStyle: 'social',
    distanceKm: null,
    canViewProfile: true,
  });
  expect(storedText(publicView.locationLabel)).toBe('US');

  await db.run(sql`
    UPDATE profile_privacy_settings SET location_visibility = 'city' WHERE owner_id = 'bob'
  `);
  expect(await viewBob(db, 'alice')).toMatchObject({
    distanceKm: null,
  });

  await db.run(sql`
    UPDATE profile_privacy_settings SET account_private = TRUE WHERE owner_id = 'bob'
  `);
  expect(await viewBob(db, 'alice')).toMatchObject({
    isPrivateAccount: true,
    canViewProfile: false,
    playStyle: null,
    locationLabel: null,
    distanceKm: null,
    friendsCount: null,
    matchesCount: null,
    winsCount: null,
  });
  const selfView = await viewBob(db, 'bob');
  expect(selfView).toMatchObject({
    isPrivateAccount: true,
    canViewProfile: true,
    playStyle: 'social',
    distanceKm: null,
  });
  expect(storedText(selfView.locationLabel)).toBe('Phoenix, US');
});

test('deleted privacy settings fall back while remaining details stay visible', async () => {
  const db = await openDeletedBobProfile();
  await db.run(sql`
    UPDATE profile_privacy_settings SET account_private = TRUE WHERE owner_id = 'bob'
  `);
  await db.run(sql`
    UPDATE profile_privacy_settings SET deleted_at = ${STAMP} WHERE owner_id = 'bob'
  `);
  await db.run(sql`
    UPDATE profile_details SET deleted_at = ${STAMP} WHERE owner_id = 'alice'
  `);
  const defaultView = await viewBob(db, 'alice');
  expect(defaultView).toMatchObject({
    isPrivateAccount: false,
    canViewProfile: true,
    playStyle: 'social',
    distanceKm: null,
  });
  expect(defaultView.locationLabel).toBeNull();
});

test('profile, activity, and recommendations stay readable without the match table', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  await insertProfile(db, 'alice');
  await insertProfile(db, 'bob');
  await db.run(
    sql`INSERT INTO spaces_users (id,space_id,user_id,joined) VALUES ('a','s','alice',TRUE),('b','s','bob',TRUE)`
  );
  const profile = plain(
    await userProfileViewRunner.run(ctx(db, 'alice'), {
      userId: 'bob',
    })
  );
  expect(profile.matchesCount).toBe(0);
  expect(profile.winsCount).toBe(0);
  expect(storedText(profile.username)).toBe('bob');
  const activity = plain(
    await userActivityFeedRunner.run(ctx(db, 'alice'), {
      userId: 'bob',
    })
  );
  expect(activity.restricted).toBe(false);
  expect(activity.items.filter((item) => item.kind === 'match')).toEqual([]);
  const recommended = plain(
    await recommendedFriendsRunner.run(ctx(db, 'alice'), {
      limit: 8,
    })
  );
  expect(recommended.recommendations.map((item) => item.userId)).toEqual([
    'bob',
  ]);
  expect(
    recommended.recommendations[0]?.reasons.some(
      (reason) => reason.code === 'played_together'
    )
  ).toBe(false);
});

test('a recorded match still counts when the match table exists', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  await insertProfile(db, 'alice');
  await insertProfile(db, 'bob');
  await insertFinishedGame(db);
  const profile = plain(
    await userProfileViewRunner.run(ctx(db, 'alice'), {
      userId: 'bob',
    })
  );
  expect(profile.matchesCount).toBe(1);
  expect(profile.winsCount).toBe(0);
  const activity = plain(
    await userActivityFeedRunner.run(ctx(db, 'bob'), {
      userId: 'bob',
    })
  );
  expect(activity.items.map((item) => item.kind)).toContain('match');
  expect(
    activity.items.find((item) => item.kind === 'match')?.matchResult
  ).toBe('lost');
  const recommended = plain(
    await recommendedFriendsRunner.run(ctx(db, 'alice'), {
      limit: 8,
    })
  );
  expect(
    recommended.recommendations[0]?.reasons.some(
      (reason) => reason.code === 'played_together'
    )
  ).toBe(true);
});

test('recommendations rank by shared match seats across all four colors', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  for (const id of ['alice', 'bob', 'charlie', 'dana']) {
    await insertProfile(db, id);
  }
  await insertFinishedGame(db);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (
      id, white_id, black_id, red_id, blue_id, created_at, deleted_at
    ) VALUES
      (${'game-2'}, ${'bob'}, ${'alice'}, ${'charlie'}, ${'charlie'}, ${STAMP}, NULL),
      (${'game-3'}, ${'charlie'}, ${'alice'}, ${'alice'}, ${'bob'}, ${STAMP}, NULL),
      (${'game-4'}, ${'charlie'}, NULL, NULL, ${'alice'}, ${STAMP}, NULL),
      (${'deleted'}, ${'alice'}, ${'bob'}, NULL, NULL, ${STAMP}, ${STAMP}),
      (${'unrelated'}, ${'bob'}, ${'dana'}, NULL, NULL, ${STAMP}, NULL)
  `);

  const { recommendations } = plain(
    await recommendedFriendsRunner.run(ctx(db, 'alice'), { limit: 8 })
  );
  expect(
    recommendations.map(({ userId, score, reasons }) => ({
      userId,
      score,
      reasons,
    }))
  ).toEqual([
    {
      userId: 'bob',
      score: 75,
      reasons: [{ code: 'played_together', count: 3 }],
    },
    {
      userId: 'charlie',
      score: 75,
      reasons: [{ code: 'played_together', count: 3 }],
    },
  ]);
});

test('finds a real opponent beyond 60 strangers and respects either block direction', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  for (let i = 0; i < 75; i++) await insertProfile(db, 'a' + String(i));
  await insertProfile(db, 'alice');
  await insertProfile(db, 'bob');
  await insertFinishedGame(db);
  const ids = async () =>
    plain(
      await recommendedFriendsRunner.run(ctx(db, 'alice'), { limit: 8 })
    ).recommendations.map((r) => r.userId);
  expect(await ids()).toEqual(['bob']);
  await db.run(
    sql`INSERT INTO friends_blocks (id,blocker_id,blocked_id) VALUES ('b','bob','alice')`
  );
  expect(await ids()).toEqual([]);
  await db.run(
    sql`UPDATE friends_blocks SET blocker_id='alice', blocked_id='bob'`
  );
  expect(await ids()).toEqual([]);
});

test('a seven-day restriction hides a shared-space contact with or without match history', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  for (const id of ['alice', 'bob', 'carol', 'dave', 'eve'])
    await insertProfile(db, id);
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined)
    SELECT id, 'room', id, TRUE FROM profile
  `);
  await db.run(sql`
    INSERT INTO friends_blocks (id, blocker_id, blocked_id)
    VALUES ('sent', 'alice', 'carol'), ('received', 'dave', 'alice')
  `);
  await db.run(sql`
    INSERT INTO friends_reports (id, reporter_id, subject_id, decision, reviewed_at, evidence)
    VALUES ('restriction', 'reviewer', 'bob', 'restrict', ${STAMP}, 'private evidence')
  `);
  const candidates = async () => {
    const result = plain(
      await recommendedFriendsRunner.run(ctx(db, 'alice'), { limit: 8 })
    );
    expect(JSON.stringify(result)).not.toContain('private evidence');
    return result.recommendations.map((row) => row.userId);
  };
  expect(await candidates()).toEqual(['eve']);
  await insertFinishedGame(db);
  expect(await candidates()).toEqual(['eve']);
  await db.run(sql`
    UPDATE friends_reports SET reviewed_at = '2026-09-24T00:00:00.000Z'
  `);
  expect(await candidates()).toEqual(['bob', 'eve']);
});

test('open reports from established accounts never suppress discovery', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  for (const id of ['alice', 'bob', 'r1', 'r2', 'r3'])
    await insertProfile(db, id);
  await insertFinishedGame(db);
  const count = async () =>
    plain(await recommendedFriendsRunner.run(ctx(db, 'alice'), { limit: 8 }))
      .recommendations.length;
  for (const id of ['r1', 'r2', 'r3'])
    await db.run(
      sql`INSERT INTO friends_reports(id, reporter_id, subject_id, reason, created_at) VALUES (${id},${id},'bob','spam',${STAMP})`
    );
  expect(await count()).toBe(1);
  for (const id of ['r1', 'r2', 'r3']) {
    await db.run(
      sql`UPDATE profile SET created_at='2026-01-01T00:00:00.000Z' WHERE id = ${id}`
    );
    expect(await count()).toBe(1);
  }
  await db.run(
    sql`UPDATE friends_reports SET created_at='2026-09-01T00:00:00.000Z' WHERE reporter_id='r1'`
  );
  expect(await count()).toBe(1);
  await db.run(
    sql`UPDATE friends_reports SET created_at=${STAMP} WHERE reporter_id='r1'`
  );
  expect(await count()).toBe(1);
  await db.run(
    sql`UPDATE friends_reports SET decision='dismiss' WHERE reporter_id='r1'`
  );
  expect(await count()).toBe(1);
});

test('mutual friends create a suggestion only while the person accepts discovery and contact', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  for (const id of ['alice', 'bob', 'cara']) await insertProfile(db, id);
  await db.run(
    sql`INSERT INTO friends_friendships(id,user_low,user_high) VALUES ('ab','alice','bob'),('bc','bob','cara')`
  );
  const people = async () =>
    plain(await recommendedFriendsRunner.run(ctx(db, 'alice'), { limit: 8 }))
      .recommendations;
  expect(await people()).toMatchObject([
    { userId: 'cara', reasons: [{ code: 'mutual_friends', count: 1 }] },
  ]);
  await db.run(
    sql`INSERT INTO profile_privacy_settings(id,owner_id,discoverable_in_recommendations) VALUES ('c','cara',FALSE)`
  );
  expect(await people()).toEqual([]);
  await db.run(
    sql`UPDATE profile_privacy_settings SET discoverable_in_recommendations=TRUE,friend_requests_policy='nobody'`
  );
  expect(await people()).toEqual([]);
  await db.run(
    sql`UPDATE profile_privacy_settings SET friend_requests_policy='friends_of_friends'`
  );
  expect(await people()).toHaveLength(1);
  await db.run(
    sql`INSERT INTO friends_requests(id,from_user_id,to_user_id,status) VALUES ('ac','alice','cara','declined')`
  );
  expect(await people()).toEqual([]);
});

test('a profile counts and lists a shared win as a win for each winner only', async () => {
  const db = await openConformanceDb(SOCIAL_TABLES);
  for (const id of ['alice', 'bob', 'carol']) await insertProfile(db, id);
  await insertFinishedGame(db);
  await db.run(sql`
    UPDATE chess_multiplayer_games
    SET outcome = 'draw', winners = 'white,red', red_id = 'carol'
  `);
  const seen = [];
  for (const userId of ['alice', 'bob', 'carol']) {
    const view = plain(
      await userProfileViewRunner.run(ctx(db, userId), { userId })
    );
    const feed = plain(
      await userActivityFeedRunner.run(ctx(db, userId), { userId })
    );
    const match = feed.items.find((item) => item.kind === 'match');
    seen.push([userId, view.matchesCount, view.winsCount, match?.matchResult]);
  }
  expect(seen).toEqual([
    ['alice', 1, 1, 'won'],
    ['bob', 1, 0, 'lost'],
    ['carol', 1, 1, 'won'],
  ]);
});

test.each([
  ['alice', 'bob'],
  ['bob', 'alice'],
])(
  'activity is private after %s blocks %s despite an old profile link',
  async (one, other) => {
    const db = await openConformanceDb(SOCIAL_TABLES);
    try {
      await insertProfile(db, 'alice');
      await insertProfile(db, 'bob');
      await insertFinishedGame(db);
      await db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('x',${one},${other})`
      );
      const feed = plain(
        await userActivityFeedRunner.run(ctx(db, 'alice'), { userId: 'bob' })
      );
      expect(feed).toMatchObject({ restricted: true, items: [] });
    } finally {
      await db.disconnect();
    }
  }
);
