import { expect, test } from 'bun:test';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachPipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createMutationClient,
  prefetchMutationCapture,
} from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { ensureFrameworkSchema } from '@pkgs/sync-engine-client-ts/local-schema';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';

const budgetNotes = defineTable({
  domain: 'budget',
  name: 'budget_notes',
  columns: {
    body: 'text',
  },
});
const budgetSchema = registerTables([budgetNotes]);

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

async function openFixture() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await ensureFrameworkSchema(raw);
  await reconcileSqliteSchema(raw, budgetSchema);
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-18T00:00:00.000Z'),
    createId,
  };
  return { raw, env, createId };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 32; i += 1) await Promise.resolve();
}

function gateTx(
  inner: SqlClient,
  posted: string[],
  gate: Promise<void>
): SqlClient {
  const hold = <T>(sqlText: string, started: Promise<T>): Promise<T> => {
    posted.push(sqlText);
    return gate.then(() => started);
  };
  const client: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    query: (query) => hold(query.sql, inner.query(query)),
    run: (query) => hold(query.sql, inner.run(query)),
    runBatch: (statements) => {
      for (const statement of statements) posted.push(statement.sql);
      const started = (async () => {
        for (const statement of statements) await inner.run(statement);
      })();
      return gate.then(() => started);
    },
    transaction: (fn) => fn(client),
  };
  return client;
}

function gatedDb(
  inner: SqlClient,
  posted: string[],
  gate: Promise<void>
): SqlClient {
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (query) => inner.query(query),
    run: (query) => inner.run(query),
    prepare: (query) => inner.prepare(query),
    transaction: (fn) =>
      inner.transaction(async (rawTx) => {
        const tx = gateTx(rawTx, posted, gate);
        attachPipelinedCommit(tx, () => {
          posted.push('COMMIT');
        });
        return fn(tx);
      }),
  };
}

test('a local write posts the row, bookkeeping, and commit before sqlite replies', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const posted: string[] = [];
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const saveNote = defineMutation({
      name: 'saveNoteRoundTrip',
      args: noteArgsSchema(),
      async run({ tx }, args) {
        await tx.run(sql`
          INSERT INTO budget_notes (id, body)
          VALUES (${args.id}, ${args.body})
        `);
      },
    });
    const client = createMutationClient({
      db: gatedDb(raw, posted, gate),
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    const pending = client.mutate(saveNote, { id: 'n1', body: 'now' });
    await flushMicrotasks();
    const joined = posted.join('\n');
    expect(joined).toContain('budget_notes');
    expect(joined).toContain('sync_engine_mutations');
    expect(joined).toContain('sync_engine_optimistic_peer_rows');
    expect(posted[posted.length - 1]).toBe('COMMIT');
    const commitAt = posted.indexOf('COMMIT');
    const postedBeforeCommit = posted.slice(0, commitAt);
    expect(commitAt).toBeGreaterThan(0);
    expect(
      postedBeforeCommit.some((sqlText) => sqlText.includes('budget_notes'))
    ).toBe(true);
    release();
    expect((await pending).ok).toBe(true);
    const stored = await raw.query(sql<{ body: string }>`
      SELECT body FROM budget_notes WHERE id = ${'n1'}
    `);
    expect(stored).toEqual([{ body: 'now' }]);
  } finally {
    release();
    await raw.disconnect();
  }
});

test('a conditional update that sees zero changes still inserts the row', async () => {
  const { raw, env, createId } = await openFixture();
  try {
    const saveNote = defineMutation({
      name: 'saveNoteIfMissing',
      args: noteArgsSchema(),
      async run({ tx }, args) {
        const updated = await tx.run(sql`
          UPDATE budget_notes SET body = ${args.body} WHERE id = ${args.id}
        `);
        if (updated.changes === 0) {
          await tx.run(sql`
            INSERT INTO budget_notes (id, body)
            VALUES (${args.id}, ${args.body})
          `);
        }
      },
    });
    const client = createMutationClient({
      db: raw,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    expect(
      (await client.mutate(saveNote, { id: 'missing', body: 'created' })).ok
    ).toBe(true);
    expect(
      (await client.mutate(saveNote, { id: 'missing', body: 'edited' })).ok
    ).toBe(true);
    const stored = await raw.query(sql<{ id: string; body: string }>`
      SELECT id, body FROM budget_notes ORDER BY id
    `);
    expect(stored).toEqual([{ id: 'missing', body: 'edited' }]);
  } finally {
    await raw.disconnect();
  }
});

function roundTripCountingDb(inner: SqlClient) {
  const waves: string[][] = [];
  let inFlight = 0;
  let currentWave: string[] | null = null;
  const record = async <T>(
    sqlText: string,
    exec: () => Promise<T>
  ): Promise<T> => {
    if (inFlight === 0) {
      currentWave = [];
      waves.push(currentWave);
    }
    currentWave?.push(sqlText);
    inFlight += 1;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await exec();
    } finally {
      inFlight -= 1;
    }
  };
  const wrapTx = (tx: SqlClient): SqlClient => {
    const wrapped: SqlClient = {
      connect: () => tx.connect(),
      disconnect: () => tx.disconnect(),
      prepare: (q) => tx.prepare(q),
      query: (q) => record(q.sql, () => tx.query(q)),
      run: (q) => record(q.sql, () => tx.run(q)),
      runBatch: (statements) =>
        record(
          statements.map((statement) => statement.sql).join('\n'),
          async () => {
            for (const statement of statements) await tx.run(statement);
          }
        ),
      transaction: (fn) => fn(wrapped),
    };
    attachPipelinedCommit(wrapped, () => {
      currentWave?.push('COMMIT');
    });
    return wrapped;
  };
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => inner.query(q),
    run: (q) => inner.run(q),
    transaction: (fn) => inner.transaction((tx) => fn(wrapTx(tx))),
  };
  return {
    db,
    waves: () => waves.map((wave) => [...wave]),
    reset: () => {
      waves.length = 0;
    },
  };
}

test('a pending-ux local write overlaps reobserve with its first read wave and finishes in two turns', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  const counted = roundTripCountingDb(raw);
  try {
    const savePendingNote = defineMutation({
      name: 'savePendingNoteRoundTrip',
      pendingUx: 'pending',
      args: noteArgsSchema(),
      async run({ tx }, args) {
        const existing = await tx.query(sql<{ body: string }>`
          SELECT body FROM budget_notes WHERE id = ${args.id}
        `);
        if (existing[0]?.body === args.body) return;
        await tx.run(sql`
          INSERT INTO budget_notes (id, body)
          VALUES (${args.id}, ${args.body})
          ON CONFLICT (id) DO UPDATE SET body = excluded.body
        `);
      },
    });
    const client = createMutationClient({
      db: counted.db,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });

    const first = await client.mutate(savePendingNote, {
      id: 'n1',
      body: 'first',
    });
    expect(first.ok).toBe(true);
    const firstWaves = counted.waves();
    expect(firstWaves).toHaveLength(2);
    expect(
      firstWaves[0]?.some((text) => text.includes('sync_engine_mutations'))
    ).toBe(true);
    expect(firstWaves[0]?.some((text) => text.includes('budget_notes'))).toBe(
      true
    );
    expect(firstWaves[1]?.at(-1)).toBe('COMMIT');

    counted.reset();
    const reobserved = await client.mutate(savePendingNote, {
      id: 'n1',
      body: 'first',
    });
    expect(reobserved).toEqual(first);
    const reobservedSql = counted.waves().flat().join('\n');
    expect(reobservedSql).not.toContain('INSERT INTO sync_engine_mutations');
    expect(reobservedSql).not.toContain('INSERT INTO budget_notes');
  } finally {
    await raw.disconnect();
  }
});

test('a reobserved pending-ux choice returns its queued id even when the body would refuse a duplicate', async () => {
  const { raw, env, createId } = await openFixture();
  await prefetchMutationCapture();
  let calls = 0;
  try {
    const saveOnce = defineMutation({
      name: 'savePendingNoteOnce',
      pendingUx: 'pending',
      args: noteArgsSchema(),
      async run({ tx }, args) {
        calls += 1;
        const rows = await tx.query(sql<{ id: string }>`
          SELECT id FROM budget_notes WHERE id = ${args.id}
        `);
        if (rows.length > 0) throw new Error('already written');
        await tx.run(sql`
          INSERT INTO budget_notes (id, body)
          VALUES (${args.id}, ${args.body})
        `);
      },
    });
    const client = createMutationClient({
      db: raw,
      env,
      ids: { clientId: 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });

    const first = await client.mutate(saveOnce, { id: 'n1', body: 'only' });
    expect(first.ok).toBe(true);
    const second = await client.mutate(saveOnce, { id: 'n1', body: 'only' });
    expect(second).toEqual(first);
    expect(calls).toBe(2);
  } finally {
    await raw.disconnect();
  }
});
