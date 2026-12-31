import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { attachPush } from '@platform/sync-engine-client/attach-push';
import type { MergeApplierDeps } from '@platform/sync-engine-client/merge';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type {
  QueryDef,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { describeQueryStatements } from '@platform/sync-engine-snapshots-client/query-statements';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

function pushFixture(subscribed: string[]) {
  const pubsub: PubSub = {
    publish: async () => undefined,
    subscribe: (topic) => {
      subscribed.push(topic);
      return () => undefined;
    },
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  const rows: QueryDef<unknown> = {
    storage: 'entities',
    authority: 'server',
    name: 'rows',
    run: async () => ({}),
    hydrates: [],
    entryChannel: () => ['user:reader', 'user:host', 'room:space'],
  };
  const queryRegistry: QueryRegistry = { rows };
  return { pubsub, queryRegistry };
}

// regression: push-subscribes-to-other-peoples-user-topics
test('push subscribes only to the topics the person can be granted', async () => {
  const { timers } = createHarnessClock();
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  const mergeDeps: MergeApplierDeps = {
    db,
    registry: {},
    bus: createTableChangeBus(),
    clientId: 'device',
    env: {
      actorId: 'actor',
      deviceId: 'device',
      accountId: null,
      isAnon: true,
      now: () => new Date(0),
      createId: () => 'fixture-id',
    },
  };
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries: async (batch) =>
      batch.map(() => ({ status: 'not_modified' as const })),
    getMergeDeps: () => mergeDeps,
    onError: () => undefined,
    onSynced: () => undefined,
    timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  const subscribed: string[] = [];
  const { pubsub, queryRegistry } = pushFixture(subscribed);
  runtime.start();
  await runtime.subscribe({ name: 'rows', params: {} }).waitForFirstSync();
  const detach = attachPush({
    pubsub,
    runtime,
    queryRegistry,
    getChannelsCtx: () => ({ actorId: 'reader' }),
    remakePubSub: () => pubsub,
    canSubscribe: (topic) =>
      !topic.startsWith('user:') || topic === 'user:reader',
    db,
    timers,
    now: () => 0,
  });
  try {
    for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
    expect([...subscribed].sort()).toEqual(['room:space', 'user:reader']);
  } finally {
    detach();
    await runtime.stopAndDrain();
    await db.disconnect();
  }
});

async function createIncrementalTopicFixture() {
  const { timers } = createHarnessClock();
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  const mergeDeps: MergeApplierDeps = {
    db,
    registry: {},
    bus: createTableChangeBus(),
    clientId: 'device',
    env: {
      actorId: 'actor',
      deviceId: 'device',
      accountId: null,
      isAnon: true,
      now: () => new Date(0),
      createId: () => 'fixture-id',
    },
  };
  const batches: string[][] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries: async (batch) => {
      batches.push(batch.map((q) => q.name));
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    getMergeDeps: () => mergeDeps,
    onError: () => undefined,
    onSynced: () => undefined,
    timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  const pubsub: PubSub = {
    publish: async () => undefined,
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  const makeQuery = (name: string, topic: string): QueryDef<unknown> => ({
    storage: 'entities',
    authority: 'server',
    name,
    run: async () => ({}),
    hydrates: [],
    entryChannel: () => [topic],
  });
  const queryRegistry: QueryRegistry = {
    existing: makeQuery('existing', 'user:actor'),
    extra: makeQuery('extra', 'room:extra'),
  };
  return { timers, db, batches, runtime, pubsub, queryRegistry };
}

test('incremental push topic changes wake only scopes on newly added topics and skip unrelated scopes', async () => {
  const { timers, db, batches, runtime, pubsub, queryRegistry } =
    await createIncrementalTopicFixture();
  runtime.start();
  const existingSub = runtime.subscribe({ name: 'existing', params: {} });
  await existingSub.waitForFirstSync();
  const detach = attachPush({
    pubsub,
    runtime,
    queryRegistry,
    getChannelsCtx: () => ({ actorId: 'actor' }),
    remakePubSub: () => pubsub,
    db,
    timers,
    now: () => 0,
  });
  try {
    for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
    batches.length = 0;

    const extraSub = runtime.subscribe({ name: 'extra', params: {} });
    await extraSub.waitForFirstSync();
    for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
    expect(batches.flat()).not.toContain('existing');
    expect(batches.flat()).toContain('extra');

    batches.length = 0;
    extraSub.unsubscribe();
    for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
    expect(batches).toEqual([]);
  } finally {
    detach();
    existingSub.unsubscribe();
    await runtime.stopAndDrain();
    await db.disconnect();
  }
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
}

function grantFixture() {
  const reading = (name: string, table: string, statement: Sql<QueryRow>) =>
    defineQuery({
      hydrates: [table],
      name,
      entryChannel: () => ['user:actor'],
      run: async (ctx) => ({ [table]: await ctx.db.query(statement) }),
    });
  const topicMap: TopicMap = {
    memberships: {
      topics: () => [],
      subscribeTopics: (row) => [`room:${String(row['place_id'])}`],
    },
  };
  return {
    queryRegistry: {
      membership: reading(
        'membership',
        'memberships',
        sql`SELECT * FROM memberships`
      ),
      visible: reading(
        'visible',
        'places',
        sql`
          SELECT p.* FROM places AS p JOIN memberships AS m ON m.place_id = p.id
        `
      ),
      unrelated: reading('unrelated', 'settings', sql`SELECT * FROM settings`),
    },
    topicMap,
  };
}

async function openGrantFixture(args: { readonly connected: boolean }) {
  const { timers, db, batches, runtime, pubsub } =
    await createIncrementalTopicFixture();
  await db.run(sql`
    CREATE TABLE memberships (id TEXT PRIMARY KEY, place_id TEXT, deleted_at TEXT)
  `);
  const { queryRegistry, topicMap } = grantFixture();
  await Promise.all(Object.values(queryRegistry).map(describeQueryStatements));
  runtime.start();
  const subs = Object.keys(queryRegistry).map((name) =>
    runtime.subscribe({ name, params: {} })
  );
  await Promise.all(subs.map((sub) => sub.waitForFirstSync()));
  const link = args.connected
    ? pubsub
    : { ...pubsub, status: () => 'connecting' as const };
  const join = (id: string, placeId: string) =>
    db.run(sql`
      INSERT INTO memberships (id, place_id, deleted_at)
      VALUES (${id}, ${placeId}, NULL)
    `);
  let refreshTopics = (): void => undefined;
  const attach = async () => {
    batches.length = 0;
    const detach = attachPush({
      pubsub: link,
      runtime,
      queryRegistry,
      topicMap,
      getChannelsCtx: () => ({ actorId: 'actor' }),
      remakePubSub: () => link,
      onBindTopicRefresh: (refresh) => {
        refreshTopics = refresh;
      },
      db,
      timers,
      now: () => 0,
    });
    await settle();
    return detach;
  };
  return {
    join,
    attach,
    asked: () => [...new Set(batches.flat())].sort(),
    afterRefresh: async () => {
      batches.length = 0;
      refreshTopics();
      await settle();
    },
    close: async (detach: () => void) => {
      detach();
      for (const sub of subs) sub.unsubscribe();
      await runtime.stopAndDrain();
      await db.disconnect();
    },
  };
}

// regression: held-row-grant-skips-other-queries
test('a held row granting a new topic to a live subscription fetches every subscription that reads the granting table', async () => {
  const device = await openGrantFixture({ connected: true });
  const detach = await device.attach();
  try {
    await device.join('m1', 'granted');
    await device.afterRefresh();
    expect(device.asked()).toEqual(['membership', 'visible']);
  } finally {
    await device.close(detach);
  }
});

// regression: known-membership-reloads-everything-at-every-open
test('a grant the device already held when it opened asks again only for what joined the topic', async () => {
  const device = await openGrantFixture({ connected: true });
  await device.join('m1', 'known');
  const detach = await device.attach();
  try {
    expect(device.asked()).toEqual(['membership']);
  } finally {
    await device.close(detach);
  }
});

test('a grant the device already held waits for the connection, which asks for everything', async () => {
  const device = await openGrantFixture({ connected: false });
  await device.join('m1', 'known');
  const detach = await device.attach();
  try {
    expect(device.asked()).toEqual([]);
  } finally {
    await device.close(detach);
  }
});
