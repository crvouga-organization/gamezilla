import { expect, test } from 'bun:test';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { raw } from '@platform/sql-shared/sql';
import { deriveScopeRowTopics } from '@platform/sync-engine-client/attach-push-held-rows';
import type {
  QueryDef,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { defineTopicMap } from '@platform/sync-engine-shared/topic-map';

async function seededDatabase() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await db.run(
    raw('CREATE TABLE spaces (id TEXT, ended_at TEXT, deleted_at TEXT)')
  );
  await db.run(
    raw(
      'CREATE TABLE spaces_users (id TEXT, space_id TEXT, user_id TEXT, deleted_at TEXT)'
    )
  );
  await db.run(
    sql`INSERT INTO spaces (id, ended_at, deleted_at) VALUES (${'live'}, ${null}, ${null})`
  );
  await db.run(
    sql`INSERT INTO spaces (id, ended_at, deleted_at) VALUES (${'over'}, ${'2026-10-19T00:00:00.000Z'}, ${null})`
  );
  await db.run(
    sql`INSERT INTO spaces_users (id, space_id, user_id, deleted_at) VALUES (${'m1'}, ${'live'}, ${'me'}, ${null})`
  );
  await db.run(
    sql`INSERT INTO spaces_users (id, space_id, user_id, deleted_at) VALUES (${'m2'}, ${'over'}, ${'me'}, ${null})`
  );
  return db;
}

const topicMap = defineTopicMap({
  spaces: {
    topics: () => [],
    subscribeTopics: () => [],
  },
  spaces_users: {
    topics: () => [],
    subscribeTopics: (row, _ctx, held) =>
      (held['spaces'] ?? []).some(
        (space) => space['id'] === row['space_id'] && space['ended_at'] != null
      )
        ? []
        : [`room:${String(row['space_id'])}`],
  },
});

// regression: mqtt-ended-space-rooms-never-granted
test('a membership consults the held rows of other subscription tables', async () => {
  const mySpaceUsers: QueryDef<unknown> = {
    storage: 'entities',
    authority: 'server',
    name: 'mySpaceUsers',
    run: async () => ({}),
    hydrates: ['spaces_users'],
  };
  const queryRegistry: QueryRegistry = { mySpaceUsers };
  const db = await seededDatabase();
  try {
    const topics = await deriveScopeRowTopics({
      db,
      queryRegistry,
      topicMap,
      defaultEntryChannel: undefined,
      channelsCtx: { actorId: 'me' },
      active: [{ scope: 'mySpaceUsers', name: 'mySpaceUsers', params: {} }],
    });
    expect(topics.get('mySpaceUsers')).toEqual(['room:live']);
  } finally {
    await db.disconnect();
  }
});

test('a sweep resolves held rows once for all scopes but keeps their entry channels distinct', async () => {
  const db = await seededDatabase();
  let calls = 0;
  try {
    const topics = await deriveScopeRowTopics({
      db,
      queryRegistry: {
        members: {
          storage: 'entities',
          authority: 'server',
          name: 'members',
          run: async () => ({}),
          hydrates: ['spaces_users'],
        },
      },
      topicMap: {
        spaces_users: {
          topics: () => [],
          subscribeTopics: () => {
            calls++;
            return ['room:common'];
          },
        },
      },
      defaultEntryChannel: (params) =>
        !!params && typeof params === 'object' && 'a' in params
          ? ['room:a']
          : ['room:b'],
      channelsCtx: { actorId: 'me' },
      active: [
        { scope: 'a', name: 'members', params: { a: true } },
        { scope: 'b', name: 'members', params: { b: true } },
      ],
    });
    expect(calls).toBe(2);
    expect(topics.get('a')).toEqual(['room:a', 'room:common']);
    expect(topics.get('b')).toEqual(['room:b', 'room:common']);
  } finally {
    await db.disconnect();
  }
});
