import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import {
  attachPipelinedCommit,
  type SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import {
  defineMutation,
  rememberRead,
} from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { defineTopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';

type WaveTracker = {
  readonly db: SqlClient;
  readonly waves: () => number;
  readonly commitWave: () => number;
};

function trackedClient(
  client: SqlClient,
  track: <T>(work: () => Promise<T>) => Promise<T>
): SqlClient {
  return propagateRequestMeta(client, {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (query) => client.prepare(query),
    query: (query) => track(() => client.query(query)),
    run: (query) => track(() => client.run(query)),
    transaction: (fn, mode) => client.transaction((tx) => fn(tx), mode),
  });
}

function macrotaskWaves(inner: SqlClient): WaveTracker {
  let inFlight = 0;
  let waves = 0;
  let commitWave = 0;
  const track = async <T>(work: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    query: (query) => track(() => inner.query(query)),
    run: (query) => track(() => inner.run(query)),
    transaction: (fn, mode) =>
      inner.transaction((tx) => {
        attachPipelinedCommit(tx, () => {
          commitWave = waves;
        });
        return fn(trackedClient(tx, track));
      }, mode),
  };
  return { db, waves: () => waves, commitWave: () => commitWave };
}

const saveBody = z.object({
  verdicts: z.array(
    z.object({ mutationId: z.string(), status: z.string() }).strict()
  ),
  topicPushSeqs: z.record(z.string(), z.string()).optional(),
});

function isItemRows(value: unknown): value is { id: string }[] {
  return Array.isArray(value);
}

function saveItemMutation() {
  return defineMutation({
    name: 'saveItem',
    sealsAtWrite: true,
    args: z.object({ id: z.string(), title: z.string() }),
    readAhead(tx, args) {
      void rememberRead(
        tx,
        `item:${args.id}`,
        () =>
          tx.query(
            sql<{ id: string }>`SELECT id FROM items WHERE id = ${args.id}`
          ),
        isItemRows
      );
    },
    async run(ctx, args) {
      await rememberRead(
        ctx.tx,
        `item:${args.id}`,
        () =>
          ctx.tx.query(
            sql<{ id: string }>`SELECT id FROM items WHERE id = ${args.id}`
          ),
        isItemRows
      );
      await finishWriteWave(
        ctx.tx,
        ctx.tx.run(
          sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
        )
      );
    },
  });
}

function connectedPubsub(): PubSub {
  return {
    publish: () => Promise.resolve(undefined),
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

async function openItemsDb(): Promise<SqlClient> {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await reconcileSqliteSchema(raw, syncEngineServerSchema);
  await raw.run(sql`
    CREATE TABLE items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )
  `);
  return raw;
}

function confirmApp(db: SqlClient, now: () => number) {
  return createSyncApp({
    resolveAuth: async (_request, sqlClient) => {
      if (sqlClient !== undefined) {
        await sqlClient.query(sql<Record<string, unknown>>`SELECT 1`);
      }
      return {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
      };
    },
    getSql: () => db,
    queries: queryRegistry([]),
    mutations: mutationRegistry([saveItemMutation()]),
    now,
    createId: () => 'gen-1',
    pubsub: connectedPubsub(),
    rowImageFanout: true,
    topicMap: defineTopicMap({
      items: { topics: () => ['user:alice'] },
    }),
    nextCheckpoint: () => '1',
  });
}

function saveRequest(): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id: 'm-save-1',
          name: 'saveItem',
          args: JSON.stringify({ id: 'i-1', title: 'hi' }),
          clientId: 'c-1',
          seq: 1,
          createdAt: '2026-12-18T00:00:00.000Z',
          originTraceparent: null,
        },
      ],
    }),
  };
}

test('a foreground save confirms in two database waves and commits with the writes', async () => {
  const raw = await openItemsDb();
  const tracked = macrotaskWaves(raw);
  const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 18) });
  const app = confirmApp(tracked.db, clock.clock.now);
  try {
    const response = await app.request('http://test/mutations', saveRequest());
    expect(response.status).toBe(200);
    const body = saveBody.parse(await response.json());
    expect(body.verdicts).toEqual([
      { mutationId: 'm-save-1', status: 'applied' },
    ]);
    expect(body.topicPushSeqs?.['user:alice']).toBe('1');
    expect(tracked.waves()).toBeLessThanOrEqual(2);
    expect(tracked.commitWave()).toBe(tracked.waves());
    const rows = await raw.query(
      sql<{
        id: string;
        title: string;
      }>`SELECT id, title FROM items WHERE id = ${'i-1'}`
    );
    expect(rows).toEqual([{ id: 'i-1', title: 'hi' }]);
  } finally {
    await raw.disconnect();
  }
});

function watcherTopicMap(onLookup: () => void) {
  return defineTopicMap({
    items: {
      topics: () => ['user:alice'],
      topicsByRow: async (rows, _ctx, db) => {
        onLookup();
        if (db === undefined) return rows.map(() => ['user:alice']);
        const rawId = rows[0]?.['id'];
        const itemId =
          typeof rawId === 'string' || typeof rawId === 'number'
            ? String(rawId)
            : '';
        const watchers = await db.query(
          sql<{
            user_id: string;
          }>`SELECT user_id FROM watchers WHERE item_id = ${itemId}`
        );
        return rows.map(() => [
          'user:alice',
          ...watchers.map((w) => `user:${w.user_id}`),
        ]);
      },
    },
    watchers: {
      topics: () => [],
      fallbackTopics: () => [],
    },
  });
}

function batchSaveRequest(
  mutations: readonly {
    readonly id: string;
    readonly name: string;
    readonly args: Record<string, unknown>;
    readonly seq: number;
  }[]
): RequestInit {
  return {
    ...saveRequest(),
    body: JSON.stringify({
      mutations: mutations.map((m) => ({
        id: m.id,
        name: m.name,
        args: JSON.stringify(m.args),
        clientId: 'c-1',
        seq: m.seq,
        createdAt: '2026-12-18T00:00:00.000Z',
        originTraceparent: null,
      })),
    }),
  };
}

function watchedConfirmApp(args: {
  readonly db: SqlClient;
  readonly mutations: ReturnType<typeof mutationRegistry>;
  readonly now: () => number;
  readonly onLookup: () => void;
}) {
  let ids = 0;
  return createSyncApp({
    resolveAuth: async (_request, sqlClient) => {
      if (sqlClient !== undefined) {
        await sqlClient.query(sql<Record<string, unknown>>`SELECT 1`);
      }
      return {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
      };
    },
    getSql: () => args.db,
    queries: queryRegistry([]),
    mutations: args.mutations,
    now: args.now,
    createId: () => `gen-${++ids}`,
    pubsub: connectedPubsub(),
    rowImageFanout: true,
    topicMap: watcherTopicMap(args.onLookup),
    nextCheckpoint: () => '1',
  });
}

function saveWatchedMutation() {
  return defineMutation({
    name: 'saveWatched',
    sealsAtWrite: true,
    args: z.object({ id: z.string(), title: z.string() }),
    prefetchTopics: (args) => [
      {
        table: 'items',
        row: { id: args.id },
        dependsOnTables: ['watchers'],
        match: (row) => row['id'] === args.id,
      },
    ],
    async run(ctx, args) {
      await ctx.tx.query(
        sql<{ id: string }>`SELECT id FROM items WHERE id = ${args.id}`
      );
      await finishWriteWave(
        ctx.tx,
        ctx.tx.run(
          sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
        )
      );
    },
  });
}

function batchWatcherMutations(onAuth: (actorId: string | undefined) => void) {
  const writeItem = defineMutation({
    name: 'writeItem',
    args: z.object({ id: z.string(), title: z.string() }),
    prefetchTopics: (args) => [
      {
        table: 'items',
        row: { id: args.id },
        dependsOnTables: ['watchers'],
        match: (row) => row['id'] === args.id,
      },
    ],
    async run(ctx, args) {
      await ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
      );
    },
  });
  const addWatcher = defineMutation({
    name: 'addWatcher',
    sealsAtWrite: true,
    args: z.object({ id: z.string(), itemId: z.string(), userId: z.string() }),
    readAhead(_tx, _args, auth) {
      onAuth(auth?.actorId);
    },
    async run(ctx, args) {
      await finishWriteWave(
        ctx.tx,
        ctx.tx.run(
          sql`INSERT INTO watchers (id, item_id, user_id) VALUES (${args.id}, ${args.itemId}, ${args.userId})`
        )
      );
    },
  });
  return mutationRegistry([writeItem, addWatcher]);
}

test('a save with dynamic topicsByRow prefetches topics alongside reads and commits on the write wave', async () => {
  const raw = await openItemsDb();
  await raw.run(
    sql`CREATE TABLE watchers (item_id TEXT NOT NULL, user_id TEXT NOT NULL)`
  );
  await raw.run(
    sql`INSERT INTO watchers (item_id, user_id) VALUES (${'i-1'}, ${'bob'})`
  );
  const tracked = macrotaskWaves(raw);
  const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 18) });
  let topicLookups = 0;
  const app = watchedConfirmApp({
    db: tracked.db,
    mutations: mutationRegistry([saveWatchedMutation()]),
    now: clock.clock.now,
    onLookup: () => {
      topicLookups += 1;
    },
  });
  try {
    const response = await app.request(
      'http://test/mutations',
      batchSaveRequest([
        {
          id: 'm-watch-1',
          name: 'saveWatched',
          args: { id: 'i-1', title: 'hi' },
          seq: 1,
        },
      ])
    );
    expect(response.status).toBe(200);
    const body = saveBody.parse(await response.json());
    expect(body.topicPushSeqs).toEqual({ 'user:alice': '1', 'user:bob': '1' });
    expect(topicLookups).toBe(1);
    expect(tracked.waves()).toBeLessThanOrEqual(3);
    expect(tracked.commitWave()).toBe(tracked.waves());
  } finally {
    await raw.disconnect();
  }
});

test('a second batch mutation receives settledAuth in readAhead and invalidates stale topic prefetches when a dependency table is written', async () => {
  const raw = await openItemsDb();
  await raw.run(
    sql`CREATE TABLE watchers (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  const tracked = macrotaskWaves(raw);
  const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 18) });
  let seenAuthActor: string | undefined;
  let topicLookups = 0;
  const app = watchedConfirmApp({
    db: tracked.db,
    mutations: batchWatcherMutations((actorId) => {
      seenAuthActor = actorId;
    }),
    now: clock.clock.now,
    onLookup: () => {
      topicLookups += 1;
    },
  });
  try {
    const response = await app.request(
      'http://test/mutations',
      batchSaveRequest([
        {
          id: 'm-1',
          name: 'writeItem',
          args: { id: 'i-1', title: 'hi' },
          seq: 1,
        },
        {
          id: 'm-2',
          name: 'addWatcher',
          args: { id: 'w-1', itemId: 'i-1', userId: 'carol' },
          seq: 2,
        },
      ])
    );
    expect(response.status).toBe(200);
    const body = saveBody.parse(await response.json());
    expect(seenAuthActor).toBe('alice');
    expect(topicLookups).toBe(2);
    expect(body.topicPushSeqs).toEqual({
      'user:alice': '1',
      'user:carol': '1',
    });
  } finally {
    await raw.disconnect();
  }
});
