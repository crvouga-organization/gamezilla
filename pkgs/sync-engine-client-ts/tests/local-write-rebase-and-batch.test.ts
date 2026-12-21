import { expect, test } from 'bun:test';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  AST_MUTATION_SQL,
  createMutationClient,
} from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';
import {
  applyFullMerge,
  applyRowImages,
} from '@pkgs/sync-engine-client-ts/merge';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
import { createTableChangeSqlClient } from '@pkgs/sync-engine-client-ts/table-change-sql-client';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-types';

const notes = defineTable({
  domain: 'rebase',
  name: 'rebase_notes',
  columns: {
    body: 'text',
  },
});
const notesSchema = registerTables([notes]);

const saveNote = defineMutation({
  name: 'saveRebaseNote',
  args: {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) => {
        if (
          typeof value === 'object' &&
          value !== null &&
          'id' in value &&
          'body' in value &&
          typeof value.id === 'string' &&
          typeof value.body === 'string'
        ) {
          return { value: { id: value.id, body: value.body } };
        }
        return { issues: [{ message: 'invalid args' }] };
      },
    },
  },
  async run({ tx }, args) {
    await tx.run(sql`
      INSERT INTO rebase_notes (id, body)
      VALUES (${args.id}, ${args.body})
      ON CONFLICT (id) DO UPDATE SET body = excluded.body
    `);
  },
});

async function openFixture() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await ensureFrameworkSchema(raw);
  await reconcileSqliteSchema(raw, notesSchema);
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-16T00:00:00.000Z'),
    createId,
  };
  return { raw, env, createId };
}

function observeTransactions(raw: SqlClient) {
  let inTx = false;
  let outsideQueries = 0;
  const db: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => {
      if (!inTx) outsideQueries += 1;
      return raw.query(q);
    },
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: async (fn) => {
      inTx = true;
      try {
        return await raw.transaction(fn);
      } finally {
        inTx = false;
      }
    },
  };
  return { db, isInTx: () => inTx, outsideQueries: () => outsideQueries };
}

function withBatchTracking(inner: SqlClient) {
  const batches: (readonly Sql<unknown>[])[] = [];
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (q) => inner.query(q),
    run: (q) => inner.run(q),
    prepare: (q) => inner.prepare(q),
    transaction: (fn) =>
      inner.transaction((tx) => {
        const batchedTx: SqlClient = {
          connect: () => tx.connect(),
          disconnect: () => tx.disconnect(),
          query: (q) => tx.query(q),
          run: (q) => tx.run(q),
          prepare: (q) => tx.prepare(q),
          transaction: (innerFn) => innerFn(batchedTx),
          runBatch: async (statements) => {
            batches.push(statements);
            for (const statement of statements) await tx.run(statement);
          },
        };
        return fn(batchedTx);
      }),
  };
  return { db, batches };
}

function noteRow(body: string) {
  return {
    id: 'n1',
    body,
    created_at: '2026-12-16T00:00:00.000Z',
    updated_at: '2026-12-16T00:00:00.000Z',
    deleted_at: null,
  };
}

test('applyFullMerge and applyRowImages load lazy mutation registry outside the SQLite transaction and avoid loading AST parser', async () => {
  const { raw, env, createId } = await openFixture();
  try {
    const bus = createTableChangeBus();
    const mutationClient = createMutationClient({
      db: raw,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    expect(
      (await mutationClient.mutate(saveNote, { id: 'n1', body: 'mine' })).ok
    ).toBe(true);

    const observed = observeTransactions(raw);
    const registry: MutationRegistry = { [saveNote.name]: saveNote };
    let loadCalls = 0;
    let registryLoadedInTx = false;
    const loadRegistry = (): Promise<MutationRegistry> =>
      new Promise<MutationRegistry>((resolve) => {
        loadCalls += 1;
        if (observed.isInTx()) registryLoadedInTx = true;
        resolve(registry);
      });
    const deps = {
      db: observed.db,
      registry: loadRegistry,
      env,
      bus,
      clientId: 'device-1',
    };

    await applyFullMerge(deps, {
      scopeHash: 'scope-1',
      checkpoint: '1',
      hash: 'h1',
      tables: { rebase_notes: [noteRow('server-old')] },
    });
    expect(loadCalls).toBe(1);
    expect(registryLoadedInTx).toBe(false);
    expect(AST_MUTATION_SQL.peek()).toBeUndefined();

    const queriesAfterColdMerge = observed.outsideQueries();
    await applyRowImages(deps, { rebase_notes: [noteRow('peer-old')] });
    expect(observed.outsideQueries()).toBe(queriesAfterColdMerge);
    expect(AST_MUTATION_SQL.peek()).toBeUndefined();
    const rows = await raw.query<{ body: string }>(
      sql`SELECT body FROM rebase_notes WHERE id = ${'n1'}`
    );
    expect(rows).toEqual([{ body: 'mine' }]);
  } finally {
    await raw.disconnect();
  }
});

test('optimistic local write batches mutation choice and peer-row bookkeeping in one runBatch call and emits changed tables', async () => {
  const { raw, env, createId } = await openFixture();
  try {
    const bus = createTableChangeBus();
    const emitted: string[][] = [];
    bus.subscribe((tables) => emitted.push([...tables].sort()));
    const { db: batchedDb, batches } = withBatchTracking(raw);
    const appDb = createTableChangeSqlClient(batchedDb, bus);
    const client = createMutationClient({
      db: appDb,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });

    const res = await client.mutate(saveNote, { id: 'n1', body: 'fast' });
    expect(res.ok).toBe(true);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
    expect(batches[0]?.[0]?.sql).toContain('INSERT INTO sync_engine_mutations');
    expect(batches[0]?.[1]?.sql).toContain('sync_engine_optimistic_peer_rows');
    expect(emitted).toEqual([
      [
        'rebase_notes',
        'sync_engine_mutations',
        'sync_engine_optimistic_peer_rows',
      ],
    ]);
  } finally {
    await raw.disconnect();
  }
});
