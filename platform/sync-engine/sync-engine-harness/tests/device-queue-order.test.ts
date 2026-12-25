import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { storeMutationChoice } from '@platform/sync-engine-client/apply-queued-mutation';
import { pendingNote } from '@platform/sync-engine-harness/mutations';
import { exampleAppSchema } from '@platform/sync-engine-harness/schema';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import {
  RECEIPT_SETTLE_MS,
  reconcileMutationReceipts,
} from '@platform/sync-engine-server/reconcile-mutation-receipts';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import {
  syncEngineLocalSchema,
  syncEngineServerSchema,
} from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import {
  readPending,
  toWireRow,
} from '@platform/sync-engine-snapshots-client/stored-mutation-rows';

const DEVICE = 'phone';
const START = 1700000000000;

async function openDb(
  ...schemas: Parameters<typeof reconcileSqliteSchema>[1][]
): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  for (const schema of schemas) await reconcileSqliteSchema(db, schema);
  return db;
}

async function choose(queue: SqlClient, id: string): Promise<void> {
  await storeMutationChoice(queue, {
    id,
    name: pendingNote.name,
    args: { id, title: id, body: id },
    clientId: DEVICE,
    optimisticWrites: false,
    originTraceparent: null,
    originSessionId: null,
    originBuildSha: null,
    createdAt: new Date(START).toISOString(),
    deletedAt: null,
  });
}

async function acknowledged(queue: SqlClient, id: string): Promise<void> {
  await queue.run(
    sql`UPDATE sync_engine_mutations SET deleted_at = ${new Date(START).toISOString()} WHERE id = ${id}`
  );
}

function openServer(db: SqlClient, clock: { now: number }) {
  let id = 0;
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: DEVICE,
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => db,
    queries: {},
    mutations: mutationRegistry([pendingNote]),
    now: () => clock.now,
    createId: () => `receipt-${++id}`,
  });
  return async (queue: SqlClient) => {
    clock.now += 1_000;
    const pending = await readPending(queue, DEVICE, 10);
    const response = await app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ mutations: pending.map(toWireRow) }),
    });
    expect(response.status).toBe(200);
    for (const row of pending) await acknowledged(queue, row.id);
  };
}

async function problems(db: SqlClient, nowMs: number): Promise<string[]> {
  const verdicts = await reconcileMutationReceipts(db, {
    now: () => nowMs + RECEIPT_SETTLE_MS,
    report: () => undefined,
  });
  return verdicts.map((v) => `${v.mutationId}:${v.problems.join('+')}`);
}

test("each of a device's local queues is ordered on its own", async () => {
  // regression: device-queues-judged-as-one-order
  const server = await openDb(syncEngineServerSchema, exampleAppSchema);
  const account = await openDb(syncEngineLocalSchema);
  const rebuilt = await openDb(syncEngineLocalSchema);
  try {
    const clock = { now: START };
    const upload = openServer(server, clock);
    for (const id of ['earlier-1', 'earlier-2', 'third']) {
      await choose(account, id);
      if (id !== 'third') await acknowledged(account, id);
    }
    await upload(account);
    await choose(rebuilt, 'first-again');
    await upload(rebuilt);

    expect(await problems(server, clock.now)).toEqual([
      'third:',
      'first-again:',
    ]);
  } finally {
    await Promise.all([server, account, rebuilt].map((db) => db.disconnect()));
  }
});

test('a queue applied out of its own order is still reported', async () => {
  const server = await openDb(syncEngineServerSchema, exampleAppSchema);
  const queue = await openDb(syncEngineLocalSchema);
  try {
    const clock = { now: START };
    const upload = openServer(server, clock);
    await choose(queue, 'one');
    await choose(queue, 'two');
    await acknowledged(queue, 'one');
    await upload(queue);
    await queue.run(
      sql`UPDATE sync_engine_mutations SET deleted_at = NULL WHERE id = ${'one'}`
    );
    await upload(queue);

    expect(await problems(server, clock.now)).toEqual([
      'two:out_of_order',
      'one:',
    ]);
  } finally {
    await Promise.all([server, queue].map((db) => db.disconnect()));
  }
});
