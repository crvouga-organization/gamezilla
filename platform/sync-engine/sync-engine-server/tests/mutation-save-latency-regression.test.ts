import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { notifyChannels } from '@pkgs/sync-engine-server-ts/notify-channels';
import { prepareMutationPush } from '@pkgs/sync-engine-server-ts/prepare-mutation-push';
import { processMutationsBatch } from '@pkgs/sync-engine-server-ts/process-mutations-batch';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { defineTopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';

async function yieldMicrotasks(steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await Promise.resolve();
  }
}

async function openSyncDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(sql`
    CREATE TABLE items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE tags (
      id TEXT PRIMARY KEY,
      item_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )
  `);
  return db;
}

function wrapWaveTracker(inner: SqlClient) {
  let inFlight = 0;
  let waves = 0;
  let maxConcurrency = 0;
  const waveOf: Array<{ readonly sql: string; readonly wave: number }> = [];
  const track = async <T>(text: string, work: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    const currentWave = waves;
    inFlight += 1;
    if (inFlight > maxConcurrency) maxConcurrency = inFlight;
    waveOf.push({ sql: text.trim(), wave: currentWave });
    await yieldMicrotasks(2);
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  const wrapLeaf = (client: SqlClient): SqlClient => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => client.prepare(q),
    query: (q) => track(q.sql, () => client.query(q)),
    run: (q) => track(q.sql, () => client.run(q)),
    transaction: (fn, mode) => client.transaction(fn, mode),
  });
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => track(q.sql, () => inner.query(q)),
    run: (q) => track(q.sql, () => inner.run(q)),
    transaction: (fn, mode) =>
      inner.transaction((tx) => fn(wrapLeaf(tx)), mode),
  };
  return {
    db,
    waveOf,
    reset: () => {
      waves = 0;
      maxConcurrency = 0;
      waveOf.length = 0;
    },
    waves: () => waves,
    maxConcurrency: () => maxConcurrency,
  };
}

test('processMutationsBatch pipelines SAVEPOINT with sync_engine_mutations_applied claim in one wave', async () => {
  const raw = await openSyncDb();
  const tracker = wrapWaveTracker(raw);
  const saveItem = defineMutation({
    name: 'saveItem',
    args: z.object({ id: z.string(), title: z.string() }),
    async run(ctx, args) {
      await ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
      );
    },
  });
  try {
    await tracker.db.transaction(async (tx) => {
      await processMutationsBatch({
        transaction: tx,
        registry: mutationRegistry([saveItem]),
        auth: {
          actorId: 'alice',
          deviceId: 'dev-1',
          accountId: 'alice',
          isAnon: false,
        },
        mutations: [
          {
            id: 'm-1',
            name: 'saveItem',
            args: JSON.stringify({ id: 'i-1', title: 'hello' }),
            clientId: 'c-1',
            seq: 1,
            createdAt: '2026-12-09T00:00:00.000Z',
            originTraceparent: null,
          },
        ],
        now: () => Date.parse('2026-12-09T00:00:00.000Z'),
        createId: () => 'gen-1',
      });
    });

    const savepoint = tracker.waveOf.find((entry) =>
      entry.sql.includes('SAVEPOINT sync_engine_mutation')
    );
    const claim = tracker.waveOf.find((entry) =>
      entry.sql.includes('INSERT INTO sync_engine_mutations_applied')
    );
    expect(savepoint).toBeDefined();
    expect(claim).toBeDefined();
    expect(claim?.wave).toBe(savepoint?.wave);
  } finally {
    await raw.disconnect();
  }
});

test('prepareMutationPush resolves async multi-table topicMap once per table in parallel', async () => {
  const raw = await openSyncDb();
  const tracker = wrapWaveTracker(raw);
  let itemResolverCalls = 0;
  let tagResolverCalls = 0;
  const topicMap = defineTopicMap({
    items: {
      topics: () => ['user:alice'],
      async topicsByRow(rows, _ctx, db) {
        itemResolverCalls += 1;
        await db?.query(sql<{ ok: number }>`SELECT 1 AS ok`);
        return rows.map(() => ['user:alice', 'room:space-1']);
      },
    },
    tags: {
      topics: () => ['user:alice'],
      async topicsByRow(rows, _ctx, db) {
        tagResolverCalls += 1;
        await db?.query(sql<{ ok: number }>`SELECT 2 AS ok`);
        return rows.map(() => ['user:alice', 'user:bob']);
      },
    },
  });

  try {
    tracker.reset();
    const push = await prepareMutationPush({
      db: tracker.db,
      auth: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
      },
      captures: [
        {
          tables: ['items', 'tags'],
          ids: { items: ['i-1'], tags: ['t-1'] },
          images: {
            items: [{ id: 'i-1', title: 'hello' }],
            tags: [{ id: 't-1', item_id: 'i-1' }],
          },
        },
      ],
      topicMap,
      rowImageFanout: true,
      now: () => Date.parse('2026-12-09T00:00:00.000Z'),
    });

    expect(itemResolverCalls).toBe(1);
    expect(tagResolverCalls).toBe(1);
    expect([...push.pushSeqs.keys()].sort()).toEqual([
      'room:space-1',
      'user:alice',
      'user:bob',
    ]);
    expect(tracker.waves()).toBe(2);
    expect(tracker.maxConcurrency()).toBe(2);
  } finally {
    await raw.disconnect();
  }
});

function buildOverlapApp(raw: SqlClient, trackWork: () => Promise<void>) {
  const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 9) });
  const pubsub: PubSub = {
    publish: async () => {
      await trackWork();
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  const saveItem = defineMutation({
    name: 'saveItem',
    args: z.object({ id: z.string(), title: z.string() }),
    async run(ctx, args) {
      await ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
      );
    },
  });
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => raw,
    queries: queryRegistry([]),
    mutations: mutationRegistry([saveItem]),
    now: clock.clock.now,
    createId: () => 'gen-1',
    pubsub,
    rowImageFanout: true,
    topicMap: defineTopicMap({
      items: { topics: () => ['user:alice'] },
    }),
    onCommittedMutations: async () => {
      await trackWork();
    },
  });
}

test('mountMutationsRoute overlaps publishPushMessages with onCommittedMutations', async () => {
  const raw = await openSyncDb();
  let activePostCommit = 0;
  let maxConcurrentPostCommit = 0;
  const app = buildOverlapApp(raw, async () => {
    activePostCommit += 1;
    if (activePostCommit > maxConcurrentPostCommit) {
      maxConcurrentPostCommit = activePostCommit;
    }
    await yieldMicrotasks(4);
    activePostCommit -= 1;
  });
  try {
    const res = await app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'm-overlap-1',
            name: 'saveItem',
            args: JSON.stringify({ id: 'i-1', title: 'hi' }),
            clientId: 'c-1',
            seq: 1,
            createdAt: '2026-12-09T00:00:00.000Z',
            originTraceparent: null,
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    expect(maxConcurrentPostCommit).toBe(2);
  } finally {
    await raw.disconnect();
  }
});

function buildFailingPublishApp(raw: SqlClient, onDrainCompleted: () => void) {
  const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 9) });
  const saveItem = defineMutation({
    name: 'saveItem',
    args: z.object({ id: z.string(), title: z.string() }),
    async run(ctx, args) {
      await ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
      );
    },
  });
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => raw,
    queries: queryRegistry([]),
    mutations: mutationRegistry([saveItem]),
    now: clock.clock.now,
    createId: () => 'gen-1',
    nextCheckpoint: () => {
      throw new Error('checkpoint failed');
    },
    pubsub: {
      publish: async () => undefined,
      subscribe: () => () => undefined,
      status: () => 'connected',
      onStatus: () => () => undefined,
      close: () => undefined,
    },
    rowImageFanout: true,
    topicMap: defineTopicMap({
      items: { topics: () => ['user:alice'] },
    }),
    onCommittedMutations: async () => {
      await yieldMicrotasks(6);
      onDrainCompleted();
    },
  });
}

test('notifyAfterCommit finishes onCommittedMutations even if publish work rejects first', async () => {
  const raw = await openSyncDb();
  let drainCompleted = false;
  const app = buildFailingPublishApp(raw, () => {
    drainCompleted = true;
  });
  try {
    let rejected: unknown;
    try {
      const res = await app.request('http://test/mutations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        },
        body: JSON.stringify({
          mutations: [
            {
              id: 'm-publish-reject-1',
              name: 'saveItem',
              args: JSON.stringify({ id: 'i-2', title: 'hi' }),
              clientId: 'c-1',
              seq: 1,
              createdAt: '2026-12-09T00:00:00.000Z',
              originTraceparent: null,
            },
          ],
        }),
      });
      if (res.status >= 500) rejected = new Error(`status ${res.status}`);
    } catch (error) {
      rejected = error;
    }
    expect(rejected).toBeDefined();
    expect(drainCompleted).toBe(true);
  } finally {
    await raw.disconnect();
  }
});

test('notifyChannels uses publishBatch when publishing multiple topics', async () => {
  const raw = await openSyncDb();
  let singleCalls = 0;
  let batchCalls = 0;
  let batchedTopics: string[] = [];
  const pubsub: PubSub = {
    publish: async () => {
      singleCalls += 1;
    },
    publishBatch: async (messages) => {
      batchCalls += 1;
      batchedTopics = messages.map((m) => m.topic);
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  try {
    await notifyChannels({
      pubsub,
      sql: raw,
      topics: ['user:alice', 'user:bob', 'room:space-1'],
      tables: ['items'],
      checkpoint: '1',
      now: () => Date.UTC(2026, 11, 9),
    });
    expect(batchCalls).toBe(1);
    expect(singleCalls).toBe(0);
    expect(batchedTopics.sort()).toEqual([
      'room:space-1',
      'user:alice',
      'user:bob',
    ]);
  } finally {
    await raw.disconnect();
  }
});

function openSingleMutationHarness(trackerDb: SqlClient, now: () => number) {
  const writeAndFail = defineMutation({
    name: 'writeAndFail',
    args: z.object({ id: z.string(), fail: z.boolean() }),
    async run(ctx, args) {
      await ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${'draft'})`
      );
      if (args.fail) {
        const { MutationError } = await import(
          '@pkgs/sync-engine-shared-ts/mutations-types'
        );
        throw new MutationError('REJECTED_AFTER_WRITE', 'not allowed');
      }
    },
  });
  let seqId = 0;
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => trackerDb,
    queries: queryRegistry([]),
    mutations: mutationRegistry([writeAndFail]),
    now,
    createId: () => `gen-${++seqId}`,
    topicMap: defineTopicMap({
      items: { topics: () => ['user:alice'] },
    }),
  });
  return (id: string, itemId: string, fail: boolean, seq: number) =>
    app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id,
            name: 'writeAndFail',
            args: JSON.stringify({ id: itemId, fail }),
            clientId: 'c-1',
            seq,
            createdAt: '2026-12-09T00:00:00.000Z',
            originTraceparent: null,
          },
        ],
      }),
    });
}

test('mountMutationsRoute skips SAVEPOINT on single-mutation saves and rolls back partial writes cleanly on rejection or duplicate', async () => {
  const raw = await openSyncDb();
  const tracker = wrapWaveTracker(raw);
  const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 9) });
  const postOne = openSingleMutationHarness(tracker.db, clock.clock.now);
  try {
    tracker.reset();
    const ok = await postOne('m-single-1', 'i-ok', false, 1);
    expect(ok.status).toBe(200);
    expect(
      tracker.waveOf.filter((entry) => entry.sql.includes('SAVEPOINT'))
    ).toEqual([]);

    const verdictResponseSchema = z.object({
      repeated: z.boolean().optional(),
      verdicts: z.array(
        z.object({
          status: z.string(),
          code: z.string().optional(),
        })
      ),
    });

    const dupe = await postOne('m-single-1', 'i-ok', false, 1);
    expect(dupe.status).toBe(200);
    const dupeBody = verdictResponseSchema.parse(await dupe.json());
    expect(dupeBody.repeated).toBe(true);
    expect(dupeBody.verdicts[0]?.status).toBe('applied');

    const rejected = await postOne('m-single-2', 'i-rolled-back', true, 2);
    expect(rejected.status).toBe(200);
    const rejectedBody = verdictResponseSchema.parse(await rejected.json());
    expect(rejectedBody.verdicts[0]).toMatchObject({
      status: 'rejected',
      code: 'REJECTED_AFTER_WRITE',
    });
    expect(
      await raw.query(sql<{ id: string }>`SELECT id FROM items ORDER BY id`)
    ).toEqual([{ id: 'i-ok' }]);
    expect(
      await raw.query(
        sql<{ mutation_id: string; code: string }>`
          SELECT mutation_id, code FROM sync_engine_write_rejections
        `
      )
    ).toEqual([{ mutation_id: 'm-single-2', code: 'REJECTED_AFTER_WRITE' }]);
  } finally {
    await raw.disconnect();
  }
});
