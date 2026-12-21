import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { storeMutationChoice } from '@pkgs/sync-engine-client-ts/apply-queued-mutation';
import { pendingNote } from '@pkgs/sync-engine-harness-ts/mutations';
import { exampleAppSchema } from '@pkgs/sync-engine-harness-ts/schema';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import {
  RECEIPT_SETTLE_MS,
  reconcileMutationReceipts,
} from '@pkgs/sync-engine-server-ts/reconcile-mutation-receipts';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import {
  syncEngineLocalSchema,
  syncEngineServerSchema,
} from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import {
  readPending,
  toWireRow,
} from '@pkgs/sync-engine-snapshots-client-ts/stored-mutation-rows';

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
    resolveAuth: () =>
      Promise.resolve({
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
