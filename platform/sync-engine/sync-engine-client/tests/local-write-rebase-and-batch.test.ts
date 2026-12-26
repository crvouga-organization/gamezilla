import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import {
  AST_MUTATION_SQL,
  createMutationClient,
} from '@platform/sync-engine-client/create-mutation-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-client/local-schema';
import {
  applyFullMerge,
  applyResultSnapshot,
  applyRowImages,
  denyScope,
  reapplyPendingAfterWipe,
} from '@platform/sync-engine-client/merge';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { runMergeProgram } from '@platform/sync-engine-client/run-merge-program';
import { createTableChangeBus } from '@platform/sync-engine-client/table-change-bus';
import { createTableChangeSqlClient } from '@platform/sync-engine-client/table-change-sql-client';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { programDb } from './merge-program.fixture';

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
    const loadRegistry = async (): Promise<MutationRegistry> => {
      loadCalls += 1;
      if (observed.isInTx()) registryLoadedInTx = true;
      return registry;
    };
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

async function replayFixture({
  raw,
  env,
  createId,
}: Awaited<ReturnType<typeof openFixture>>) {
  const replay = defineMutation({
    name: saveNote.name,
    args: saveNote.args,
    async run({ tx, env }, args) {
      const [held] = await tx.query(
        sql<{
          body: string;
        }>`SELECT body FROM rebase_notes WHERE id = ${args.id}`
      );
      await tx.run(
        sql`UPDATE rebase_notes SET body=${held?.body + ':' + args.body} WHERE id=${args.id}`
      );
      if (args.body === 'refused') throw new MutationError('no', 'denied');
      expect(env.actorId).toBe('alice');
    },
  });
  for (const body of ['first', 'refused', 'last', 'foreign']) {
    const client = createMutationClient({
      db: raw,
      env,
      ids: { clientId: body === 'foreign' ? 'other' : 'device-1' },
      connectivity: { isOnline: () => true },
      createId,
    });
    expect((await client.mutate(saveNote, { id: 'n1', body })).ok).toBe(true);
  }
  let programs = 0;
  const db = programDb(raw, async (tx, input) => {
    programs++;
    return runMergeProgram(tx, input, createId, async () => ({
      registry: { [saveNote.name]: replay },
      services: {},
    }));
  });
  const bus = createTableChangeBus();
  const events: string[][] = [];
  bus.subscribe((tables) => events.push([...tables]));
  registerMergeProgram(env, 'program-test.js', false);
  const deps = {
    db,
    bus,
    env,
    clientId: 'device-1',
    registry: async () => {
      throw new Error('main registry loaded');
    },
  };
  return { deps, events, programs: () => programs };
}
async function verifyMarkedReplay(
  raw: SqlClient,
  deps: Awaited<ReturnType<typeof replayFixture>>['deps']
) {
  await raw.run(
    sql`UPDATE sync_engine_mutations SET cache_replay_required=1 WHERE seq=1`
  );
  await reapplyPendingAfterWipe(deps, 'marked');
  await reapplyPendingAfterWipe(deps, 'marked');
  expect(
    await raw.query(sql<{ body: string }>`SELECT body FROM rebase_notes`)
  ).toEqual([{ body: 'peer:first:last:first' }]);
}
test('database program rebases in sequence with live reads, isolates refusals and ignores other owners', async () => {
  const fixture = await openFixture();
  const { raw } = fixture;
  try {
    const { deps, events, programs } = await replayFixture(fixture);
    let rebases = 0;
    const full = {
      scopeHash: 'a',
      checkpoint: '2',
      hash: 'h2',
      tables: { rebase_notes: [noteRow('server')] },
      onRebasedPending: () => {
        rebases++;
      },
    };
    expect(await applyFullMerge(deps, full)).toBe('applied');
    expect(
      await raw.query(sql<{ body: string }>`SELECT body FROM rebase_notes`)
    ).toEqual([{ body: 'server:first:last' }]);
    expect(
      await applyRowImages(deps, { rebase_notes: [noteRow('peer')] })
    ).toBe('applied');
    expect(
      await raw.query(sql<{ body: string }>`SELECT body FROM rebase_notes`)
    ).toEqual([{ body: 'peer:first:last' }]);
    let checks = 0;
    expect(
      await applyFullMerge(deps, {
        ...full,
        checkpoint: '3',
        isCurrent: () => ++checks === 1,
      })
    ).toBe('stale');
    expect(
      await raw.query(sql<{ body: string }>`SELECT body FROM rebase_notes`)
    ).toEqual([{ body: 'peer:first:last' }]);
    expect(
      await raw.query(
        sql<{
          last_checkpoint: string;
        }>`SELECT last_checkpoint FROM sync_engine_scope_meta WHERE scope_hash='a'`
      )
    ).toEqual([{ last_checkpoint: '2' }]);
    expect(await applyFullMerge(deps, full)).toBe('stale');
    await verifyMarkedReplay(raw, deps);
    expect(programs()).toBe(6);
    expect(rebases).toBe(1);
    expect(events).toEqual([
      ['rebase_notes'],
      ['rebase_notes'],
      ['rebase_notes'],
    ]);
  } finally {
    await raw.disconnect();
  }
});

test('missing program falls back before writes, lost response rolls back without a retry', async () => {
  const { raw, env, createId } = await openFixture();
  try {
    let calls = 0;
    const db = programDb(raw, async (tx, input) => {
      if (++calls === 1) return null;
      await runMergeProgram(tx, input, createId, async () => ({
        registry: {},
        services: {},
      }));
      throw new Error('lost reply');
    });
    registerMergeProgram(env, 'program-test.js', false);
    const deps = {
      db,
      env,
      clientId: 'device-1',
      registry: {},
      bus: createTableChangeBus(),
    };
    const full = {
      scopeHash: 'a',
      checkpoint: '1',
      hash: 'h',
      tables: { rebase_notes: [noteRow('first')] },
    };
    expect(await applyFullMerge(deps, full)).toBe('applied');
    await expect(
      applyFullMerge(deps, {
        ...full,
        checkpoint: '2',
        tables: { rebase_notes: [noteRow('second')] },
      })
    ).rejects.toThrow('lost reply');
    expect(calls).toBe(2);
    expect(
      await raw.query(sql<{ body: string }>`SELECT body FROM rebase_notes`)
    ).toEqual([{ body: 'first' }]);
  } finally {
    await raw.disconnect();
  }
});

function snapshotInput(scopeHash: string, pinned: Set<string>) {
  return {
    scopeHash,
    queryName: 'summary',
    retention: 'opportunistic',
    checkpoint: '1',
    hash: 'h',
    result: {
      value: { count: 1 },
      sources: ['rebase_notes'],
      sourceAsOf: '1',
      period: null,
    },
    isCurrent: () => true,
    pinned: () => pinned,
    limits: { maxScopes: 1, maxBytes: 1024 * 1024 },
  };
}

test('result worker rolls back an eviction pinned during dispatch, then evicts and denies atomically', async () => {
  const { raw, env, createId } = await openFixture();
  try {
    const pinned = new Set(['b']);
    const calls: string[] = [];
    const db = programDb(raw, async (tx, input) => {
      calls.push(input.work.kind);
      const reply = await runMergeProgram(tx, input, createId, async () => {
        throw new Error('result loaded replay registry');
      });
      if (calls.length === 2) pinned.add('a');
      return reply;
    });
    registerMergeProgram(env, 'program-test.js', false);
    const bus = createTableChangeBus();
    const events: string[][] = [];
    bus.subscribe((tables) => events.push([...tables]));
    const deps = { db, bus, env };
    const rows = () =>
      raw.query(
        sql<{
          scope_hash: string;
          state: string;
        }>`SELECT scope_hash,state FROM sync_engine_query_snapshots ORDER BY scope_hash`
      );
    const active = () =>
      raw.query(
        sql<{
          scope_hash: string;
        }>`SELECT scope_hash FROM sync_engine_scope_meta WHERE deleted_at IS NULL`
      );
    const a = snapshotInput('a', pinned);
    const b = snapshotInput('b', pinned);
    expect(await applyResultSnapshot(deps, a)).toBe('applied');
    expect(await applyResultSnapshot(deps, b)).toBe('stale');
    expect(await rows()).toEqual([{ scope_hash: 'a', state: 'present' }]);
    expect(await active()).toEqual([{ scope_hash: 'a' }]);
    pinned.delete('a');
    expect(await applyResultSnapshot(deps, b)).toBe('applied');
    expect(await applyResultSnapshot(deps, b)).toBe('stale');
    expect(await rows()).toEqual([{ scope_hash: 'b', state: 'present' }]);
    await denyScope(deps, {
      scopeHash: 'b',
      queryName: 'summary',
      kind: 'result',
    });
    expect(await rows()).toEqual([{ scope_hash: 'b', state: 'denied' }]);
    expect(await active()).toEqual([{ scope_hash: 'a' }]);
    expect(calls).toEqual(['result', 'result', 'result', 'result', 'deny']);
    expect(events).toEqual(
      Array(3).fill(['sync_engine_query_snapshots', 'sync_engine_scope_meta'])
    );
  } finally {
    await raw.disconnect();
  }
});
