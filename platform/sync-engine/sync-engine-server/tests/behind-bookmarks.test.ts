import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { prepareMutationPush } from '@platform/sync-engine-server/prepare-mutation-push';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

const MATCHES: TopicMap = {
  matches: {
    topics: (row) => [
      `user:${String(row['white'])}`,
      `user:${String(row['black'])}`,
    ],
    reachesBehindBookmarks: (row) => row['white'] === 'nobody',
  },
};

async function openServer() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  return Object.assign(db, {
    [Symbol.asyncDispose]: () => db.disconnect(),
  });
}

function save(db: SqlClientImplEmulatesSqlite, white: string) {
  const match = { id: 'match', white, black: 'ben' };
  return prepareMutationPush({
    db,
    auth: {
      actorId: 'ada',
      deviceId: 'phone',
      accountId: 'ada',
      isAnon: false,
    },
    captures: [
      {
        tables: ['matches'],
        ids: { matches: ['match'] },
        images: { matches: [match] },
      },
    ],
    topicMap: MATCHES,
    rowImageFanout: true,
    now: () => 1_000,
  });
}

async function countedFor(
  db: SqlClientImplEmulatesSqlite,
  topic: string
): Promise<number> {
  const [row] = await db.query(
    sql<{ n: number }>`
      SELECT n FROM sync_engine_topic_seq WHERE id = ${`${topic}#behind-bookmarks`}`
  );
  return Number(row?.n ?? 0);
}

test('a change to something old is counted for everybody it concerns', async () => {
  await using db = await openServer();
  await save(db, 'nobody');
  expect(await countedFor(db, 'user:ben')).toBe(1);
  await save(db, 'nobody');
  expect(await countedFor(db, 'user:ben')).toBe(2);
});

test('an ordinary change is not counted', async () => {
  await using db = await openServer();
  await save(db, 'ada');
  expect(await countedFor(db, 'user:ben')).toBe(0);
  expect(await countedFor(db, 'user:ada')).toBe(0);
});

test('phones hear which table changed, not that the change was counted', async () => {
  await using db = await openServer();
  const { rowsByTopic, tablesByTopic } = await save(db, 'nobody');
  const heard: unknown[] = [];
  const pubsub: PubSub = {
    publish: async (_topic, message) => {
      heard.push(message);
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  await notifyChannels({
    pubsub,
    sql: db,
    topics: ['user:ben'],
    numbers: 'stored',
    now: () => 1_000,
    ...(rowsByTopic === undefined ? {} : { rowsByTopic }),
    ...(tablesByTopic === undefined ? {} : { tablesByTopic }),
  });
  expect(heard).toMatchObject([{ tables: ['matches'] }]);
});

test('forwards nowMs to reachesBehindBookmarks', async () => {
  await using db = await openServer();
  const seen: (number | undefined)[] = [];
  await prepareMutationPush({
    db,
    auth: {
      actorId: 'ada',
      deviceId: 'phone',
      accountId: 'ada',
      isAnon: false,
    },
    captures: [
      {
        tables: ['matches'],
        ids: { matches: ['match'] },
        images: { matches: [{ id: 'match', white: 'nobody', black: 'ben' }] },
      },
    ],
    topicMap: {
      matches: {
        topics: (row) => [`user:${String(row['black'])}`],
        reachesBehindBookmarks: (_row, ctx) => {
          seen.push(ctx?.nowMs);
          return ctx?.nowMs === 4_200;
        },
      },
    },
    rowImageFanout: true,
    now: () => 4_200,
  });
  expect(seen).toEqual([4_200]);
  expect(await countedFor(db, 'user:ben')).toBe(1);
});
