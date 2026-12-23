import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import {
  attachPipelinedCommit,
  type SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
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

const saveBody = z.object({
  verdicts: z.array(z.object({ mutationId: z.string(), status: z.string() })),
  topicPushSeqs: z.record(z.string(), z.string()).optional(),
});

async function openItemsDb() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(sql`
    CREATE TABLE items (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT,
      deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE watchers (
      item_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      user_id TEXT NOT NULL
    )
  `);
  return db;
}

function macrotaskWaves(inner: SqlClient) {
  let inTransaction = 0;
  let answered = 0;
  let commitWave = 0;
  const runInWave = async <T>(work: () => Promise<T>): Promise<T> => {
    if (inTransaction === 0) return work();
    const wave = answered + 1;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await work();
    } finally {
      answered = Math.max(answered, wave);
    }
  };
  const wrap = (client: SqlClient): SqlClient =>
    propagateRequestMeta(client, {
      connect: () => client.connect(),
      disconnect: () => client.disconnect(),
      prepare: (q) => client.prepare(q),
      query: (q) => runInWave(() => client.query(q)),
      run: (q) => runInWave(() => client.run(q)),
      transaction: (fn, mode) => client.transaction(fn, mode),
    });
  const db: SqlClient = attachRequestReadScope({
    ...wrap(inner),
    transaction: (fn, mode) =>
      inner.transaction(async (tx) => {
        inTransaction += 1;
        attachPipelinedCommit(tx, () => {
          commitWave = Math.max(answered + 1, commitWave);
        });
        try {
          return await fn(wrap(tx));
        } finally {
          inTransaction -= 1;
        }
      }, mode),
  });
  return {
    db,
    waves: () => answered,
    commitWave: () => commitWave,
  };
}

function connectedPubsub(): NonNullable<
  Parameters<typeof createSyncApp>[0]['pubsub']
> {
  return {
    publish: () => Promise.resolve(undefined),
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

function readExistingItem(
  tx: Parameters<
    NonNullable<ReturnType<typeof defineMutation>['readAhead']>
  >[0],
  ownerId: string,
  id: string
) {
  return rememberRead(
    tx,
    `item:${ownerId}:${id}`,
    () =>
      tx.query(
        sql<{
          id: string;
        }>`SELECT id FROM items WHERE owner_id = ${ownerId} AND id = ${id}`
      ),
    (value): value is { id: string }[] => Array.isArray(value)
  );
}

const saveOwnedItem = defineMutation({
  name: 'saveOwnedItem',
  sealsAtWrite: true,
  args: z.object({ id: z.string(), title: z.string() }),
  readAhead(tx, args, auth) {
    if (auth === undefined) return;
    void readExistingItem(tx, auth.actorId, args.id);
  },
  prefetchTopics: (args, auth) => [
    {
      table: 'items',
      row: { id: args.id, owner_id: auth.actorId },
      dependsOnTables: ['watchers'],
      match: (row) => row['id'] === args.id && row['owner_id'] === auth.actorId,
    },
  ],
  async run(ctx, args) {
    await readExistingItem(ctx.tx, ctx.env.actorId, args.id);
    await finishWriteWave(
      ctx.tx,
      ctx.tx.run(
        sql`INSERT INTO items (id, owner_id, title) VALUES (${args.id}, ${ctx.env.actorId}, ${args.title})`
      )
    );
  },
});

function saveRequest(mutationId: string, itemId: string): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id: mutationId,
          name: 'saveOwnedItem',
          args: JSON.stringify({ id: itemId, title: 'hello' }),
          clientId: 'c-1',
          seq: 1,
          createdAt: '2026-12-21T00:00:00.000Z',
          originTraceparent: null,
        },
      ],
    }),
  };
}

function ownedTopicMap(onLookup: (ownerId: string) => void) {
  return defineTopicMap({
    items: {
      topics: (_row, ctx) => [`user:${ctx.actorId}`],
      topicsByRow: async (rows, ctx, db) => {
        if (db === undefined) return rows.map(() => [`user:${ctx.actorId}`]);
        const out: (readonly string[])[] = [];
        for (const row of rows) {
          const rawOwner = row['owner_id'];
          const ownerId =
            typeof rawOwner === 'string' || typeof rawOwner === 'number'
              ? String(rawOwner)
              : ctx.actorId;
          const rawId = row['id'];
          const itemId =
            typeof rawId === 'string' || typeof rawId === 'number'
              ? String(rawId)
              : '';
          onLookup(ownerId);
          const watchers = await db.query(sql<{ user_id: string }>`
            SELECT user_id FROM watchers WHERE item_id = ${itemId} AND owner_id = ${ownerId}
          `);
          out.push([
            `user:${ownerId}`,
            ...watchers.map((watcher) => `user:${watcher.user_id}`),
          ]);
        }
        return out;
      },
    },
  });
}

test('a warm auth hint overlaps actor-scoped readAhead and prefetchTopics with Wave 1 auth and confirms in 2 waves', async () => {
  const raw = await openItemsDb();
  try {
    await raw.run(
      sql`INSERT INTO watchers (item_id, owner_id, user_id) VALUES (${'i-1'}, ${'alice'}, ${'bob'})`
    );
    const tracked = macrotaskWaves(raw);
    const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 21) });
    const lookups: string[] = [];
    let ids = 0;
    const app = createSyncApp({
      resolveAuth: async (_req, sqlClient) => {
        await sqlClient?.query(sql<Record<string, unknown>>`SELECT 1`);
        return {
          actorId: 'alice',
          deviceId: 'dev-1',
          accountId: 'alice',
          isAnon: false,
        };
      },
      resolveAuthHint: () => ({
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
      }),
      getSql: () => tracked.db,
      queries: queryRegistry([]),
      mutations: mutationRegistry([saveOwnedItem]),
      now: clock.clock.now,
      createId: () => `id-${++ids}`,
      pubsub: connectedPubsub(),
      rowImageFanout: true,
      topicMap: ownedTopicMap((ownerId) => lookups.push(ownerId)),
      nextCheckpoint: () => '1',
    });

    const response = await app.request(
      'http://test/mutations',
      saveRequest('m-warm-1', 'i-1')
    );
    expect(response.status).toBe(200);
    const body = saveBody.parse(await response.json());
    expect(body.topicPushSeqs).toEqual({ 'user:alice': '1', 'user:bob': '1' });
    expect(lookups).toEqual(['alice']);
    expect(tracked.waves()).toBe(2);
    expect(tracked.commitWave()).toBe(2);
  } finally {
    await raw.disconnect();
  }
});

test('a stale auth hint is discarded once real auth settles so reads and topic fanout use the verified actor', async () => {
  const raw = await openItemsDb();
  try {
    await raw.run(
      sql`INSERT INTO watchers (item_id, owner_id, user_id) VALUES (${'i-2'}, ${'guest-old'}, ${'wrong-peer'}), (${'i-2'}, ${'alice'}, ${'carol'})`
    );
    const tracked = macrotaskWaves(raw);
    const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 21) });
    const lookups: string[] = [];
    let ids = 0;
    const app = createSyncApp({
      resolveAuth: async (_req, sqlClient) => {
        await sqlClient?.query(sql<Record<string, unknown>>`SELECT 1`);
        return {
          actorId: 'alice',
          deviceId: 'dev-1',
          accountId: 'alice',
          isAnon: false,
        };
      },
      resolveAuthHint: () => ({
        actorId: 'guest-old',
        deviceId: 'dev-1',
        accountId: null,
        isAnon: true,
      }),
      getSql: () => tracked.db,
      queries: queryRegistry([]),
      mutations: mutationRegistry([saveOwnedItem]),
      now: clock.clock.now,
      createId: () => `id-${++ids}`,
      pubsub: connectedPubsub(),
      rowImageFanout: true,
      topicMap: ownedTopicMap((ownerId) => lookups.push(ownerId)),
      nextCheckpoint: () => '1',
    });

    const response = await app.request(
      'http://test/mutations',
      saveRequest('m-stale-1', 'i-2')
    );
    expect(response.status).toBe(200);
    const body = saveBody.parse(await response.json());
    expect(body.topicPushSeqs).toEqual({
      'user:alice': '1',
      'user:carol': '1',
    });
    expect(lookups).toEqual(['guest-old', 'alice']);
  } finally {
    await raw.disconnect();
  }
});
