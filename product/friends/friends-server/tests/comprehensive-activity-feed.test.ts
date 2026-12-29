import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { retypeSql, type Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import {
  type ComputedResult,
  isComputedResult,
} from '@platform/sync-engine-shared/result-query';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { userActivityFeedRunner } from '@product/friends-server/social-activity-runners';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { storedText } from '@product/moderation-shared/user-written';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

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

const gameLessonCompletions = defineTable({
  domain: 'game',
  name: 'game_lesson_completions',
  columns: {
    owner_id: 'text',
    game_id: 'text',
    lesson_id: 'text',
  },
});

const puzzleContentRevisions = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_revisions',
  columns: {
    document_id: 'text',
    owner_id: 'text',
    game_id: 'text',
    kind: 'text',
    title: 'text',
  },
});

const puzzleContentCompletions = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_completions',
  columns: {
    owner_id: 'text',
    puzzle_id: 'text',
    puzzle_revision_id: 'text',
  },
});

const puzzleContentPublications = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_publications',
  columns: {
    owner_id: 'text',
    game_id: 'text',
    kind: 'text',
    published_revision_id: 'text',
    status: 'text',
    published_at: 'timestamp',
  },
});

const ALL_TABLES = [
  ...BILLING_TABLES,
  ...FRIENDS_TABLES,
  ...PROFILE_TABLES,
  spaces,
  spacesUsers,
  gameLessonCompletions,
  puzzleContentRevisions,
  puzzleContentCompletions,
  puzzleContentPublications,
];

function plain<R>(output: R | ComputedResult<R>): R {
  return isComputedResult(output) ? output.value : output;
}

function rowStatement(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return retypeSql<Record<string, unknown>>(statement);
}

function ctx(db: SqlClient, actorId: string): QueryCtx {
  return {
    db: { query: (statement) => db.query(rowStatement(statement)) },
    env: {
      actorId,
      deviceId: `${actorId}-device`,
      accountId: actorId,
      isAnon: false,
      now: () => new Date('2026-10-10T00:00:00.000Z'),
    },
  };
}

async function seedProfiles(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ('alice', 'alice', 'alice', '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ('bob', 'bob', 'bob', '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')
  `);
}

async function createPuzzleRatings(db: SqlClient): Promise<void> {
  await db.run(sql`
    CREATE TABLE chess_puzzle_rating_events (
      id TEXT PRIMARY KEY,
      owner_id TEXT,
      puzzle_id TEXT,
      puzzle_rating INTEGER,
      outcome TEXT,
      at TEXT,
      created_at TEXT,
      updated_at TEXT,
      deleted_at TEXT
    )
  `);
}

async function seedSoloActivities(db: SqlClient): Promise<void> {
  await createPuzzleRatings(db);
  await db.run(sql`
    INSERT INTO game_lesson_completions (id, owner_id, game_id, lesson_id, created_at, updated_at)
    VALUES ('alice:tactics:develop-a-knight', 'alice', 'tactics', 'develop-a-knight', '2026-10-02T00:00:00.000Z', '2026-10-02T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, document_id, owner_id, game_id, kind, title, created_at, updated_at)
    VALUES ('rev-1', 'doc-1', 'bob', 'box-pusher', 'puzzle', 'Warehouse One', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_completions (id, owner_id, puzzle_id, puzzle_revision_id, created_at, updated_at)
    VALUES ('comp-1', 'alice', 'doc-1', 'rev-1', '2026-10-03T00:00:00.000Z', '2026-10-03T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO chess_puzzle_rating_events (id, owner_id, puzzle_id, puzzle_rating, outcome, "at", created_at, updated_at, deleted_at)
    VALUES ('cp-solved', 'alice', 'puz-1', 1450, 'solved', '2026-10-04T00:00:00.000Z', '2026-10-04T00:00:00.000Z', '2026-10-04T00:00:00.000Z', NULL)
  `);
  await db.run(sql`
    INSERT INTO chess_puzzle_rating_events (id, owner_id, puzzle_id, puzzle_rating, outcome, "at", created_at, updated_at, deleted_at)
    VALUES ('cp-failed', 'alice', 'puz-2', 1500, 'failed', '2026-10-04T01:00:00.000Z', '2026-10-04T01:00:00.000Z', '2026-10-04T01:00:00.000Z', NULL)
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, document_id, owner_id, game_id, kind, title, created_at, updated_at)
    VALUES ('rev-pub', 'doc-pub', 'alice', 'box-pusher', 'puzzle', 'My Box Trap', '2026-10-05T00:00:00.000Z', '2026-10-05T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_publications (id, owner_id, game_id, kind, published_revision_id, status, published_at, created_at, updated_at)
    VALUES ('pub-1', 'alice', 'box-pusher', 'puzzle', 'rev-pub', 'published', '2026-10-05T00:00:00.000Z', '2026-10-05T00:00:00.000Z', '2026-10-05T00:00:00.000Z')
  `);
}

async function seedSpaceActivities(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (id, title, host_id, host_member_id, host_account_id, visibility, discoverable, created_at, updated_at)
    VALUES ('sp-hosted', 'Alice Room', 'alices-phone', 'alice', 'alice', 'public', TRUE, '2026-10-06T00:00:00.000Z', '2026-10-06T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined, created_at, updated_at)
    VALUES ('su-hosted', 'sp-hosted', 'alice', ${true}, '2026-10-06T00:00:00.000Z', '2026-10-06T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO spaces (id, title, host_id, host_member_id, host_account_id, visibility, discoverable, created_at, updated_at)
    VALUES ('sp-bob', 'Bob Club', 'bobs-phone', 'bob', 'bob', 'public', TRUE, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined, created_at, updated_at)
    VALUES ('su-bob', 'sp-bob', 'alice', ${true}, '2026-10-07T00:00:00.000Z', '2026-10-07T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO spaces (id, title, host_id, host_member_id, host_account_id, visibility, discoverable, created_at, updated_at)
    VALUES ('sp-invite', 'Invite Only', 'bobs-phone', 'bob', 'bob', 'public', TRUE, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined, created_at, updated_at)
    VALUES ('su-invite', 'sp-invite', 'alice', ${false}, '2026-10-08T00:00:00.000Z', '2026-10-08T00:00:00.000Z')
  `);
}

// regression: own-space-shown-as-joined
test('a space someone started is opened, not joined, for them and for others', async () => {
  const db = await openConformanceDb(ALL_TABLES);
  await seedProfiles(db);
  await seedSpaceActivities(db);
  for (const viewer of ['alice', 'bob']) {
    const feed = plain(
      await userActivityFeedRunner.run(ctx(db, viewer), { userId: 'alice' })
    );
    expect(
      feed.items.map((item) => [item.kind, item.spaceId]).slice(0, 2)
    ).toEqual([
      ['space_joined', 'sp-bob'],
      ['space', 'sp-hosted'],
    ]);
  }
});

test('activity feed includes join date, single-player lessons, puzzles, publications, and joined spaces', async () => {
  const db = await openConformanceDb(ALL_TABLES);
  await seedProfiles(db);
  await seedSoloActivities(db);
  await seedSpaceActivities(db);

  const feed = plain(
    await userActivityFeedRunner.run(ctx(db, 'alice'), { userId: 'alice' })
  );
  expect(feed.restricted).toBe(false);
  expect(feed.items.map((item) => item.kind)).toEqual([
    'space_joined',
    'space',
    'publication',
    'puzzle',
    'puzzle',
    'lesson',
    'joined',
  ]);
  expect(feed.items[0]?.spaceId).toBe('sp-bob');
  expect(storedText(feed.items[0]?.spaceTitle)).toBe('Bob Club');
  expect(feed.items[2]?.gameId).toBe('box-pusher');
  expect(storedText(feed.items[2]?.puzzleTitle)).toBe('My Box Trap');
  expect(feed.items[3]?.id).toBe('chess_puzzle:cp-solved');
  expect(feed.items[4]?.gameId).toBe('box-pusher');
  expect(storedText(feed.items[4]?.puzzleTitle)).toBe('Warehouse One');
  expect(feed.items[5]?.gameId).toBe('tactics');
  expect(feed.items[5]?.lessonId).toBe('develop-a-knight');
  expect(feed.items[6]?.createdAt).toBe('2026-09-01T00:00:00.000Z');
});

test('puzzle activity remains visible without the lesson table', async () => {
  const db = await openConformanceDb(ALL_TABLES);
  await seedProfiles(db);
  await seedSoloActivities(db);
  await db.run(sql`DROP TABLE game_lesson_completions`);

  const feed = plain(
    await userActivityFeedRunner.run(ctx(db, 'bob'), { userId: 'alice' })
  );
  expect(feed.restricted).toBe(false);
  expect(feed.items.map((item) => item.id)).toEqual([
    'publication:pub-1',
    'chess_puzzle:cp-solved',
    'puzzle:comp-1',
    'joined:alice',
  ]);
});

test('joined spaces respect presence visibility while single-player activities remain visible', async () => {
  const db = await openConformanceDb(ALL_TABLES);
  await seedProfiles(db);
  await db.run(sql`
    INSERT INTO profile_privacy_settings (id, owner_id, presence_visibility, created_at, updated_at)
    VALUES ('priv-alice', 'alice', 'nobody', '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO spaces (id, title, host_id, host_member_id, host_account_id, visibility, discoverable, created_at, updated_at)
    VALUES ('sp-bob', 'Bob Club', 'bobs-phone', 'bob', 'bob', 'public', TRUE, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined, created_at, updated_at)
    VALUES ('su-bob', 'sp-bob', 'alice', ${true}, '2026-10-07T00:00:00.000Z', '2026-10-07T00:00:00.000Z')
  `);
  await db.run(sql`
    INSERT INTO game_lesson_completions (id, owner_id, game_id, lesson_id, created_at, updated_at)
    VALUES ('alice:tactics:opening', 'alice', 'tactics', 'opening', '2026-10-02T00:00:00.000Z', '2026-10-02T00:00:00.000Z')
  `);

  const feed = plain(
    await userActivityFeedRunner.run(ctx(db, 'bob'), { userId: 'alice' })
  );
  expect(feed.restricted).toBe(false);
  expect(feed.items.map((item) => item.kind)).toEqual(['lesson', 'joined']);
});

const CIRCLE = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'] as const;

const STAMP = '2026-10-01T00:00:00.000Z';

async function befriend(db: SqlClient, low: string, high: string) {
  await db.run(sql`
    INSERT INTO friends_friendships (id, user_low, user_high, created_at, updated_at)
    VALUES (${`${low}:${high}`}, ${low}, ${high}, ${STAMP}, ${STAMP})
  `);
}

async function block(db: SqlClient, blocker: string, blocked: string) {
  await db.run(sql`
    INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at)
    VALUES (${`${blocker}:${blocked}`}, ${blocker}, ${blocked}, ${STAMP}, ${STAMP})
  `);
}

async function hostSpace(
  db: SqlClient,
  space: {
    readonly id: string;
    readonly at: string;
    readonly discoverable: boolean | null;
    readonly visibility?: string;
    readonly guests?: readonly string[];
  }
) {
  await db.run(sql`
    INSERT INTO spaces (id, title, host_id, host_member_id, host_account_id, visibility, discoverable, created_at, updated_at)
    VALUES (${space.id}, ${space.id}, 'alices-phone', 'alice', 'alice',
      ${space.visibility ?? 'public'}, ${space.discoverable}, ${space.at}, ${space.at})
  `);
  for (const person of ['alice', ...(space.guests ?? [])]) {
    await db.run(sql`
      INSERT INTO spaces_users (id, space_id, user_id, joined, created_at, updated_at)
      VALUES (${`${space.id}:${person}`}, ${space.id}, ${person}, ${true}, ${space.at}, ${space.at})
    `);
  }
}

async function openCircle(matches: 'kept' | 'missing'): Promise<SqlClient> {
  const db = await openConformanceDb(ALL_TABLES);
  await createPuzzleRatings(db);
  if (matches === 'kept') {
    await db.run(sql`
      CREATE TABLE chess_multiplayer_games (
        id TEXT PRIMARY KEY, white_id TEXT, black_id TEXT, red_id TEXT, blue_id TEXT,
        outcome TEXT, winners TEXT, created_at TEXT, deleted_at TEXT
      )
    `);
  }
  for (const id of CIRCLE) {
    await db.run(sql`
      INSERT INTO profile (id, username, username_norm, created_at, updated_at)
      VALUES (${id}, ${id}, ${id}, ${STAMP}, ${STAMP})
    `);
  }
  await befriend(db, 'alice', 'carol');
  await befriend(db, 'alice', 'erin');
  await befriend(db, 'carol', 'dave');
  await block(db, 'alice', 'bob');
  await block(db, 'bob', 'dave');
  return db;
}

async function shownTo(db: SqlClient, viewer: string, userId: string) {
  const feed = plain(
    await userActivityFeedRunner.run(ctx(db, viewer), { userId })
  );
  return {
    friends: feed.items
      .flatMap((item) => (item.relatedUserId === null ? [] : [item]))
      .map((item) => item.relatedUserId)
      .toSorted(),
    spaces: feed.items
      .flatMap((item) => (item.spaceId === null ? [] : [item.spaceId]))
      .toSorted(),
  };
}

// regression: profile-activity-lists-hidden-spaces
test.each([{ matches: 'kept' }, { matches: 'missing' }] as const)(
  'activity lists a space only for people who may find it (match table $matches)',
  async ({ matches }) => {
    const db = await openCircle(matches);
    for (const day of ['11', '12', '13', '14', '15', '16']) {
      await hostSpace(db, {
        id: `hidden-${day}`,
        at: `2026-10-${day}T00:00:00.000Z`,
        discoverable: false,
        guests: ['carol', 'frank'],
      });
    }
    const older = { at: '2026-10-02T00:00:00.000Z', guests: ['carol'] };
    await hostSpace(db, { ...older, id: 'listed', discoverable: true });
    await hostSpace(db, { ...older, id: 'unset', discoverable: null });
    await hostSpace(db, {
      ...older,
      id: 'private',
      discoverable: null,
      visibility: 'private',
    });
    const hidden = ['11', '12', '13', '14', '15', '16'].map(
      (day) => `hidden-${day}`
    );
    const spaces = async (viewer: string, userId: string) =>
      (await shownTo(db, viewer, userId)).spaces;
    for (const stranger of ['dave', 'nobody-yet']) {
      expect(await spaces(stranger, 'alice')).toEqual(['listed', 'unset']);
    }
    expect(await spaces('bob', 'carol')).toEqual([]);
    expect(await spaces('erin', 'alice')).toEqual(hidden);
    expect(await spaces('erin', 'carol')).toEqual(hidden);
    expect(await spaces('dave', 'carol')).toEqual(hidden);
    expect(await spaces('frank', 'alice')).toEqual(hidden);
    expect(await spaces('alice', 'carol')).toEqual(hidden);
    expect(await spaces('alice', 'alice')).toEqual(hidden);
    expect(await spaces('carol', 'carol')).toEqual(hidden);
  }
);

// regression: profile-activity-names-a-blocked-person
test.each([{ matches: 'kept' }, { matches: 'missing' }] as const)(
  'activity names no friend who is on either side of a block with the viewer (match table $matches)',
  async ({ matches }) => {
    const db = await openCircle(matches);
    const friends = async (viewer: string, userId: string) =>
      (await shownTo(db, viewer, userId)).friends;
    expect(await friends('bob', 'carol')).toEqual([]);
    expect(await friends('bob', 'erin')).toEqual([]);
    expect(await friends('frank', 'carol')).toEqual(['alice', 'dave']);
    expect(await friends('carol', 'carol')).toEqual(['alice', 'dave']);
  }
);
