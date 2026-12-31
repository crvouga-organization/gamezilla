// @io-wall-ok clock
import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  createMutationClient,
  prefetchMutationCapture,
} from '@platform/sync-engine-client/create-mutation-client';
import { applyFullMerge } from '@platform/sync-engine-client/merge';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { runMergeProgram } from '@platform/sync-engine-client/run-merge-program';
import { createTableChangeSqlClient } from '@platform/sync-engine-client/table-change-sql-client';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { programDb } from './merge-program.fixture';

const notes = defineTable({
  domain: 'budget',
  name: 'budget_notes',
  columns: { body: 'text' },
});
const tags = defineTable({
  domain: 'budget',
  name: 'budget_tags',
  columns: { label: 'text' },
});
const schema = registerTables([notes, tags]);

function noteArgsSchema() {
  return {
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
        return { issues: [{ message: 'invalid note args' }] };
      },
    },
  };
}

const saveNote = defineMutation({
  name: 'saveNoteDuringMerge',
  args: noteArgsSchema(),
  async run({ tx }, args) {
    await tx.run(sql`
      INSERT INTO budget_notes (id, body)
      VALUES (${args.id}, ${args.body})
      ON CONFLICT (id) DO UPDATE SET body = excluded.body
    `);
  },
});

function mergeRows(count: number, prefix: string) {
  return {
    budget_notes: Array.from({ length: count }, (_, index) => ({
      id: `${prefix}-n${index}`,
      body: `body-${index}`,
      deleted_at: null,
    })),
    budget_tags: Array.from({ length: count }, (_, index) => ({
      id: `${prefix}-t${index}`,
      label: `label-${index}`,
      deleted_at: null,
    })),
  };
}

async function openMergeFixture() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(db, schema);
  await prefetchMutationCapture();
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-26T00:00:00.000Z'),
    createId,
  };
  const client = createMutationClient({
    db,
    env,
    ids: { clientId: 'device-1' },
    connectivity: { isOnline: () => true },
    createId,
  });
  return {
    db,
    client,
    deps: {
      db,
      registry: { [saveNote.name]: saveNote },
      env,
      bus: createTableChangeBus(),
      clientId: 'device-1',
    },
  };
}

function startWriteDuringMerge(
  db: SqlClientImplEmulatesSqlite,
  client: ReturnType<typeof createMutationClient>
) {
  const original = db.transaction.bind(db);
  const timing: {
    write: Promise<{ ok: boolean }> | undefined;
    startedAt: number;
    endedAt: number;
    chunksBeforeCompletion: number;
  } = {
    write: undefined,
    startedAt: 0,
    endedAt: 0,
    chunksBeforeCompletion: 0,
  };
  const wrapped: SqlClient['transaction'] = (fn, mode) =>
    original(async (tx: SqlClient) => {
      if (mode !== 'foreground-local-write' && timing.endedAt === 0)
        timing.chunksBeforeCompletion++;
      if (mode !== 'foreground-local-write' && timing.write === undefined) {
        timing.startedAt = performance.now();
        timing.write = client
          .mutate(saveNote, { id: 'person-note', body: 'mine' })
          .then((result) => {
            timing.endedAt = performance.now();
            return result;
          });
      }
      return fn(tx);
    }, mode);
  db.transaction = wrapped;
  return timing;
}

test('a chunked merge reads pending writes only in the final transaction', async () => {
  const { db, client, deps } = await openMergeFixture();
  try {
    const saved = await client.mutate(saveNote, {
      id: 'large-n0',
      body: 'mine',
    });
    expect(saved.ok).toBe(true);
    const transaction = db.transaction.bind(db);
    let transactions = 0;
    const readingTransactions = new Set<number>();
    db.transaction = (fn, mode) =>
      transaction((tx) => {
        transactions += 1;
        return fn({
          ...tx,
          query(statement) {
            if (statement.sql.includes('FROM sync_engine_mutations'))
              readingTransactions.add(transactions);
            return tx.query(statement);
          },
        });
      }, mode);
    const result = await applyFullMerge(deps, {
      scopeHash: 'scope-large',
      queryName: 'notesAndTags',
      checkpoint: '2',
      hash: 'hash-large',
      tables: mergeRows(100, 'large'),
    });
    expect(result).toBe('applied');
    expect(transactions).toBeGreaterThan(1);
    expect([...readingTransactions]).toEqual([transactions]);
    expect(
      await db.query(sql<{ body: string }>`
        SELECT body FROM budget_notes WHERE id = ${'large-n0'}
      `)
    ).toEqual([{ body: 'mine' }]);
  } finally {
    await db.disconnect();
  }
});

async function millisecondsToWriteDuringLargeMerge(): Promise<number> {
  const { db, client, deps } = await openMergeFixture();
  try {
    expect(
      await applyFullMerge(deps, {
        scopeHash: 'scope-seed',
        queryName: 'notesAndTags',
        checkpoint: '1',
        hash: 'hash-seed',
        tables: mergeRows(4, 'seed'),
      })
    ).toBe('applied');
    const timing = startWriteDuringMerge(db, client);
    expect(
      await applyFullMerge(deps, {
        scopeHash: 'scope-large',
        queryName: 'notesAndTags',
        checkpoint: '2',
        hash: 'hash-large',
        tables: mergeRows(4000, 'large'),
      })
    ).toBe('applied');
    expect(timing.write).toBeDefined();
    const result = await timing.write;
    expect(result?.ok).toBe(true);
    expect(timing.chunksBeforeCompletion).toBe(1);
    expect(
      await db.query(sql<{ n: number }>`
        SELECT COUNT(*) AS n FROM budget_notes WHERE id LIKE ${'large-%'}
      `)
    ).toEqual([{ n: 4000 }]);
    expect(
      await db.query(sql<{ body: string }>`
        SELECT body FROM budget_notes WHERE id = ${'person-note'}
      `)
    ).toEqual([{ body: 'mine' }]);
    return timing.endedAt - timing.startedAt;
  } finally {
    await db.disconnect();
  }
}

test('a foreground write that starts during a large merge finishes within 50 ms', async () => {
  let fastest = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < 3 && fastest >= 50; attempt += 1)
    fastest = Math.min(fastest, await millisecondsToWriteDuringLargeMerge());
  expect(fastest).toBeLessThan(50);
});

test('a merge program yields to a local save without waiting for the server verdict', async () => {
  const { db, deps } = await openMergeFixture();
  const verdict = Promise.withResolvers<void>();
  const order: string[] = [];
  let saving: Promise<{ ok: boolean }> | undefined;
  const programmed = programDb(db, (tx, input) => {
    if (input.work.kind === 'full') {
      order.push(input.work.input.mergePhase ?? 'single');
      saving ??= client.mutate(
        { ...saveNote, pendingUx: 'pending' },
        { id: 'person-note', body: 'mine' }
      );
    }
    return runMergeProgram(tx, input, deps.env.createId, async () => ({
      registry: deps.registry,
      services: {},
    }));
  });
  const client = createMutationClient({
    db: createTableChangeSqlClient(programmed, deps.bus),
    env: deps.env,
    ids: { clientId: deps.clientId },
    createId: deps.env.createId,
    connectivity: { isOnline: () => true },
    async awaitVerdict() {
      order.push('local save');
      await verdict.promise;
      return { status: 'confirmed' };
    },
  });
  registerMergeProgram(deps.env, 'program-test.js', false);
  try {
    const result = await applyFullMerge(
      { ...deps, db: programmed },
      {
        scopeHash: 'scope-chunks',
        queryName: 'notesAndTags',
        checkpoint: '2',
        hash: 'hash-chunks',
        tables: mergeRows(40, 'chunk'),
      }
    );
    expect(result).toBe('applied');
    expect(order).toEqual(['apply', 'local save', 'apply', 'finish']);
  } finally {
    verdict.resolve();
    await db.disconnect();
  }
  expect((await saving)?.ok).toBe(true);
});
