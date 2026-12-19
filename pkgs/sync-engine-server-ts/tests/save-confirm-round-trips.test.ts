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
    publish: async () => undefined,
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
