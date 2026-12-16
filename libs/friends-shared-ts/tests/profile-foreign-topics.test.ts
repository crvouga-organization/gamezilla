import { expect, test } from 'bun:test';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import {
  FRIENDS_FOREIGN_TOPICS,
  FRIENDS_TOPIC_MAP,
} from '@libs/friends-shared-ts/topic-map';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { partitionFanoutRowsByTopic } from '@pkgs/sync-engine-shared-ts/partition-fanout-rows';
import type { TopicMapCtx } from '@pkgs/sync-engine-shared-ts/topic-map';

const CTX: TopicMapCtx = {
  actorId: 'bob',
  accountId: 'bob',
  deviceId: 'phone',
  isAnon: false,
};

test('profile updates fan out to active friends and skip removed friendships', async () => {
  const db = await openConformanceDb(FRIENDS_TABLES);
  const stamp = '2026-10-01T00:00:00.000Z';
  try {
    await db.run(sql`
      INSERT INTO friends_friendships (id, user_low, user_high, created_at, deleted_at)
      VALUES
        (${'f1'}, ${'alice'}, ${'bob'}, ${stamp}, ${null}),
        (${'f2'}, ${'bob'}, ${'carol'}, ${stamp}, ${null}),
        (${'f3'}, ${'bob'}, ${'dave'}, ${stamp}, ${stamp})
    `);
    const topics = await FRIENDS_FOREIGN_TOPICS.profile.topics(
      { id: 'bob', username: 'robert_1' },
      CTX,
      db
    );
    expect([...topics].sort()).toEqual(['user:alice', 'user:carol']);

    const batch = await FRIENDS_FOREIGN_TOPICS.profile.topicsByRow(
      [{ id: 'bob' }, { id: 'alice' }, { id: 'dave' }],
      CTX,
      db
    );
    expect(batch.map((list) => [...list].sort())).toEqual([
      ['user:alice', 'user:carol'],
      ['user:bob'],
      [],
    ]);
  } finally {
    await db.disconnect();
  }
});

test('live friendship fanout attaches each peer profile row to the other friend topic', async () => {
  const db = await openConformanceDb([...FRIENDS_TABLES, ...PROFILE_TABLES]);
  const stamp = '2026-10-01T00:00:00.000Z';
  try {
    await db.run(sql`
      INSERT INTO profile (id, username, username_norm, created_at)
      VALUES
        (${'alice'}, ${'alice'}, ${'alice'}, ${stamp}),
        (${'bob'}, ${'bob'}, ${'bob'}, ${stamp}),
        (${'carol'}, ${'carol'}, ${'carol'}, ${stamp})
    `);
    const partitioned = await partitionFanoutRowsByTopic({
      topicMap: FRIENDS_TOPIC_MAP,
      ctx: CTX,
      db,
      rows: {
        friends_friendships: [
          {
            id: 'f-live',
            user_low: 'alice',
            user_high: 'bob',
            created_at: stamp,
            deleted_at: null,
          },
          {
            id: 'f-deleted',
            user_low: 'alice',
            user_high: 'carol',
            created_at: stamp,
            deleted_at: stamp,
          },
        ],
      },
    });
    expect(partitioned.get('user:alice')?.['profile']).toEqual([
      expect.objectContaining({ id: 'bob', username: 'bob' }),
    ]);
    expect(partitioned.get('user:bob')?.['profile']).toEqual([
      expect.objectContaining({ id: 'alice', username: 'alice' }),
    ]);
    expect(partitioned.get('user:carol')?.['profile']).toBeUndefined();
  } finally {
    await db.disconnect();
  }
});
