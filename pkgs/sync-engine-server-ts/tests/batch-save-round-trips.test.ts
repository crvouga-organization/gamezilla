import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { processMutationsBatch } from '@pkgs/sync-engine-server-ts/process-mutations-batch';
import type { MutationRow } from '@pkgs/sync-engine-server-ts/replay-mutation';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import * as z from 'zod';

const NOW = Date.parse('2026-12-17T00:00:00.000Z');
const RECORD = 'INSERT INTO sync_engine_observability_events';
const RELEASE = 'RELEASE SAVEPOINT sync_engine_mutation';
const SAVEPOINT = 'SAVEPOINT sync_engine_mutation';
const CLAIM = 'INSERT INTO sync_engine_mutations_applied';
const WRITE = 'INSERT INTO items';

const saveItem = defineMutation({
  name: 'saveItem',
  args: z.object({ id: z.string() }),
  async run(ctx, args) {
    await ctx.tx.run(sql`INSERT INTO items (id) VALUES (${args.id})`);
  },
});

function change(seq: number): MutationRow {
  return {
    id: `change-${seq}`,
    name: saveItem.name,
    args: JSON.stringify({ id: `item-${seq}` }),
    clientId: 'phone',
    seq,
    createdAt: new Date(NOW).toISOString(),
    originTraceparent: null,
  };
}

async function openDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(
    sql`CREATE TABLE items (id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  return db;
}

function pipelinedDatabase(
  inner: SqlClient,
  failure: { readonly at: string; readonly error: Error } | null
) {
  const sent: { readonly text: string; readonly wave: number }[] = [];
  let answered = 0;
  let aborted = false;
  let order: Promise<unknown> = Promise.resolve();
  const send = <T>(text: string, exec: () => Promise<T>): Promise<T> => {
    const wave = answered + 1;
    sent.push({ text: text.replace(/\s+/g, ' ').trim(), wave });
    const answer = order.then(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      answered = Math.max(answered, wave);
      if (aborted) throw new Error('current transaction is aborted');
      if (failure !== null && text.includes(failure.at)) {
        aborted = true;
        throw failure.error;
      }
      return exec();
    });
    order = answer.catch(() => undefined);
    return answer;
  };
  const wrap = (tx: SqlClient): SqlClient => ({
    connect: () => tx.connect(),
    disconnect: () => tx.disconnect(),
    prepare: (q) => tx.prepare(q),
    query: (q) => send(q.sql, () => tx.query(q)),
    run: (q) => send(q.sql, () => tx.run(q)),
    transaction: (body, mode) => tx.transaction(body, mode),
  });
  const waves = (fragment: string) =>
    sent
      .filter((statement) => statement.text.startsWith(fragment))
      .map((statement) => statement.wave);
  return {
    transaction: <T>(body: (tx: SqlClient) => Promise<T>) =>
      inner.transaction((tx) => body(wrap(tx))),
    waves,
  };
}

function replayBatch(tx: SqlClient, mutations: readonly MutationRow[]) {
  let ids = 0;
  return processMutationsBatch({
    transaction: tx,
    registry: mutationRegistry([saveItem]),
    auth: {
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
    },
    mutations,
    now: () => NOW,
    createId: () => `id-${++ids}`,
  });
}

// regression: batch-save-waits-on-each-log-record
test('a later change in a batch does not wait for the record and release of the one before it', async () => {
  const raw = await openDb();
  try {
    const db = pipelinedDatabase(raw, null);
    const result = await db.transaction((tx) =>
      replayBatch(tx, [change(1), change(2), change(3)])
    );
    expect(result.verdicts.map((verdict) => verdict.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    const records = db.waves(RECORD);
    const releases = db.waves(RELEASE);
    const savepoints = db.waves(SAVEPOINT);
    const claims = db.waves(CLAIM);
    for (const earlier of [0, 1]) {
      expect(releases[earlier]).toBe(records[earlier]);
      expect(savepoints[earlier + 1]).toBe(records[earlier]);
      expect(claims[earlier + 1]).toBe(records[earlier]);
    }
    expect(Math.max(...db.waves(''))).toBe(7);
    expect(
      await raw.query(sql<{ n: number }>`SELECT COUNT(*) AS n FROM items`)
    ).toEqual([{ n: 3 }]);
  } finally {
    await raw.disconnect();
  }
});

for (const at of [RECORD, RELEASE])
  test(`the failure that aborted the transaction is the one reported: ${at}`, async () => {
    const raw = await openDb();
    try {
      const conflict = Object.assign(new Error('could not serialize access'), {
        code: '40001',
      });
      const db = pipelinedDatabase(raw, { at, error: conflict });
      await expect(
        db.transaction((tx) => replayBatch(tx, [change(1), change(2)]))
      ).rejects.toBe(conflict);
      expect(db.waves(WRITE).length).toBeLessThanOrEqual(2);
      expect(
        await raw.query(sql<{ n: number }>`SELECT COUNT(*) AS n FROM items`)
      ).toEqual([{ n: 0 }]);
    } finally {
      await raw.disconnect();
    }
  });
