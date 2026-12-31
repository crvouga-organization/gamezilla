import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { raw } from '@platform/sql-shared/sql';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { runMergeProgram } from '@platform/sync-engine-client/run-merge-program';
import {
  createSweepEntry,
  type PendingEntry,
} from '@platform/sync-engine-client/subscription-pending';
import { applySweepResponses } from '@platform/sync-engine-client/subscription-runtime-sweep';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';
import { createSqlWatch } from '@platform/sync-engine-snapshots-client/sql-watch';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { programDb } from './merge-program.fixture';

const counters = defineTable({
  domain: 'commit',
  name: 'commit_counters',
  columns: { label: 'text' },
});
const schema = registerTables([counters]);

type Mode = 'program' | 'local';

type Hooks = {
  readonly beforeAnswer?: (index: number) => void;
  readonly retry?: (error: unknown) => boolean;
};

function countCommits(inner: SqlClient, hooks: Hooks) {
  const counts = { commits: 0, rollbacks: 0 };
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => inner.query(q),
    run: (q) => inner.run(q),
    transaction: async (fn, mode) => {
      try {
        const result = await inner.transaction(fn, mode);
        counts.commits += 1;
        return result;
      } catch (error) {
        counts.rollbacks += 1;
        if (hooks.retry?.(error) === true) return db.transaction(fn, mode);
        throw error;
      }
    },
  };
  return { db, counts };
}

async function openSweep(mode: Mode, hooks: Hooks = {}) {
  const store = SqlClientImplEmulatesSqlite.open();
  await store.connect();
  await ensureFrameworkSchema(store);
  await reconcileSqliteSchema(store, schema);
  const counted = countCommits(store, hooks);
  const env: MutationEnv = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-26T00:00:00.000Z'),
    createId: () => 'id-1',
  };
  let answers = 0;
  const running = { now: 0, most: 0 };
  const db =
    mode === 'local'
      ? counted.db
      : programDb(counted.db, async (tx, input) => {
          running.now += 1;
          running.most = Math.max(running.most, running.now);
          try {
            const index = answers;
            answers += 1;
            hooks.beforeAnswer?.(index);
            return await runMergeProgram(
              tx,
              input,
              () => 'id-2',
              async () => ({ registry: {}, services: {} })
            );
          } finally {
            running.now -= 1;
          }
        });
  if (mode === 'program') registerMergeProgram(env, 'commits.js', false);
  const bus = createTableChangeBus();
  const settled: string[] = [];
  const again: string[] = [];
  const ctx = {
    db,
    postQueries: async () => [],
    getMergeDeps: () => ({ db, registry: {}, env, bus, clientId: 'device-1' }),
    onError: (error: unknown) => {
      throw error;
    },
    onSynced: () => undefined,
    onScopeSettled: (scope: string) => settled.push(scope),
    askAgain: (scope: string) => again.push(scope),
    ensureBusWatch: () => undefined,
    cleanScopes: new Set<string>(),
    isRunning: () => true,
    activity: createScopeActivity(),
    recordSources: () => undefined,
    pinnedScopes: () => new Set<string>(),
    retention: DEFAULT_RETENTION_LIMITS,
  };
  return { store, counts: counted.counts, ctx, settled, again, running };
}

function answer(index: number, rows = 0): QueryResponse {
  return {
    status: 'ok',
    checkpoint: String(100 + index),
    hash: `hash-${index}`,
    tables: {
      commit_counters: Array.from({ length: rows }, (_, row) => ({
        id: `row-${index}-${row}`,
        label: `label-${index}`,
        deleted_at: null,
      })),
    },
  };
}

function entries(count: number): PendingEntry[] {
  return Array.from({ length: count }, (_, index) =>
    createSweepEntry({ name: `query${index}`, params: {} }, `scope-${index}`)
  );
}

function generations(active: readonly PendingEntry[]) {
  return new Map(active.map((entry) => [entry.scope, entry.generation]));
}

async function savedScopes(store: SqlClient) {
  const rows = await store.query(sql<{ scope_hash: string }>`
    SELECT scope_hash FROM sync_engine_scope_meta
    WHERE last_checkpoint IS NOT NULL ORDER BY last_checkpoint
  `);
  return rows.map((row) => row.scope_hash);
}

test.each(['program', 'local'] as const)(
  'a first sync of 27 small answers commits twice through the %s path',
  async (mode) => {
    const { store, counts, ctx, settled } = await openSweep(mode);
    try {
      const active = entries(27);
      await applySweepResponses({
        ctx,
        active,
        gens: generations(active),
        responses: active.map((_, index) => answer(index, index % 9 ? 0 : 1)),
      });
      const scopes = active.map((entry) => entry.scope);
      expect(counts).toEqual({ commits: 2, rollbacks: 0 });
      expect(settled).toEqual(scopes);
      expect(await savedScopes(store)).toEqual(scopes);
      expect(active.every((entry) => entry.firstDone)).toBe(true);
      expect(ctx.cleanScopes.size).toBeGreaterThan(0);
    } finally {
      await store.disconnect();
    }
  }
);

test.each(['program', 'local'] as const)(
  'each snapshot watch reads once for a committed batch of 16 %s answers',
  async (mode) => {
    const { store, counts, ctx, settled } = await openSweep(mode);
    const active = entries(16);
    const bus = ctx.getMergeDeps().bus;
    const { timers } = createHarnessClock();
    const reads: Promise<unknown>[] = [];
    const db: Pick<SqlClient, 'query'> = {
      query: (statement) => {
        const result = store.query(statement);
        reads.push(result);
        return result;
      },
    };
    const watches = active.map(({ scope }) =>
      createSqlWatch({
        db,
        bus,
        timers,
        initialSnapshot: [],
        query: sql<{ scope_hash: string }>`
          SELECT scope_hash FROM sync_engine_query_snapshots
          WHERE scope_hash = ${scope} AND deleted_at IS NULL
        `,
      })
    );
    const notifications: number[] = [];
    const stop = bus.subscribe(() => notifications.push(settled.length));
    try {
      await applySweepResponses({
        ctx,
        active,
        gens: generations(active),
        responses: active.map((_, index) => answer(index)),
      });
      await Promise.all(reads);
      expect(counts.commits).toBe(1);
      expect(notifications).toEqual(active.map((_, index) => index));
      expect(watches.map((watch) => watch.getSnapshot())).toEqual(
        active.map(({ scope }) => [{ scope_hash: scope }])
      );
      expect(reads).toHaveLength(active.length);
      expect(watches.every((watch) => watch.isCurrent())).toBe(true);
    } finally {
      stop();
      for (const watch of watches) watch.close();
      await store.disconnect();
    }
  }
);

test('one batch never writes more than 64 rows', async () => {
  const { store, counts, ctx } = await openSweep('program');
  try {
    const active = entries(4);
    await applySweepResponses({
      ctx,
      active,
      gens: generations(active),
      responses: active.map((_, index) => answer(index, 32)),
    });
    expect(counts.commits).toBe(2);
  } finally {
    await store.disconnect();
  }
});

test('an answer replaced while its batch is written is not saved, and the others are', async () => {
  const active = entries(3);
  const { store, counts, ctx, settled } = await openSweep('program', {
    beforeAnswer: (index) => {
      const [first] = active;
      if (index === 2 && first !== undefined) first.generation += 1;
    },
  });
  try {
    await applySweepResponses({
      ctx,
      active,
      gens: generations(active),
      responses: active.map((_, index) => answer(index, 1)),
    });
    expect(counts.rollbacks).toBeGreaterThan(0);
    expect(settled).toEqual(['scope-1', 'scope-2']);
    expect(await savedScopes(store)).toEqual(['scope-1', 'scope-2']);
    expect(
      await store.query(
        sql<{ id: string }>`SELECT id FROM commit_counters ORDER BY id`
      )
    ).toEqual([{ id: 'row-1-0' }, { id: 'row-2-0' }]);
  } finally {
    await store.disconnect();
  }
});

test.each(['program', 'local'] as const)(
  'an answer the database refuses leaves every other answer saved through the %s path',
  async (mode) => {
    const { store, ctx, settled } = await openSweep(mode);
    try {
      await store.run(
        raw('CREATE UNIQUE INDEX one_label ON commit_counters (lower(label))')
      );
      await store.run(sql`
        INSERT INTO commit_counters (id, label) VALUES (${'held'}, ${'LABEL-1'})
      `);
      const active = entries(20);
      await expect(
        applySweepResponses({
          ctx,
          active,
          gens: generations(active),
          responses: active.map((_, index) => answer(index, 1)),
        })
      ).rejects.toThrow('UNIQUE');
      const others = active
        .map((entry) => entry.scope)
        .filter((scope) => scope !== 'scope-1');
      expect(settled).toEqual(others);
      expect(await savedScopes(store)).toEqual(others);
    } finally {
      await store.disconnect();
    }
  }
);

test('an outdated answer inside a batch is asked for again without undoing the rest', async () => {
  const { store, counts, ctx, settled, again } = await openSweep('program');
  try {
    const active = entries(3);
    await store.run(sql`
      INSERT INTO sync_engine_scope_meta (id, scope_hash, last_checkpoint)
      VALUES (${'scope-1'}, ${'scope-1'}, ${'999'})
    `);
    await applySweepResponses({
      ctx,
      active,
      gens: generations(active),
      responses: active.map((_, index) => answer(index, 1)),
      held: new Map(
        active.map((entry) => [
          entry.scope,
          { checkpoint: null, changedUnloaded: null },
        ])
      ),
    });
    expect(counts).toEqual({ commits: 1, rollbacks: 0 });
    expect(again).toEqual(['scope-1']);
    expect(settled).toEqual(['scope-0', 'scope-2']);
    expect(
      await store.query(
        sql<{ id: string }>`SELECT id FROM commit_counters ORDER BY id`
      )
    ).toEqual([{ id: 'row-0-0' }, { id: 'row-2-0' }]);
  } finally {
    await store.disconnect();
  }
});

test('a denial is decided after the answers ahead of it are saved', async () => {
  const { store, ctx, settled } = await openSweep('program');
  try {
    const active = entries(3);
    await applySweepResponses({
      ctx,
      active,
      gens: generations(active),
      responses: [answer(0, 1), { status: 'denied' }, answer(2, 1)],
    });
    expect(settled).toEqual(['scope-0', 'scope-1', 'scope-2']);
  } finally {
    await store.disconnect();
  }
});

test('a tap that stops a batch waits for one answer at most, and the batch is saved afterwards', async () => {
  const preempted = new Error('E_TX_PREEMPTED');
  const { store, counts, ctx, settled, running } = await openSweep('program', {
    beforeAnswer: (index) => {
      if (index === 2) throw preempted;
    },
    retry: (error) => error === preempted,
  });
  try {
    const active = entries(5);
    await applySweepResponses({
      ctx,
      active,
      gens: generations(active),
      responses: active.map((_, index) => answer(index, 1)),
    });
    const scopes = active.map((entry) => entry.scope);
    expect(running.most).toBe(1);
    expect(counts).toEqual({ commits: 1, rollbacks: 1 });
    expect(settled).toEqual(scopes);
    expect(await savedScopes(store)).toEqual(scopes);
  } finally {
    await store.disconnect();
  }
});
