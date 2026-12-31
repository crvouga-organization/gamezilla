import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join, raw } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { isMutationError } from '@platform/sync-engine-shared/failures';
import type {
  MutationEnv,
  ReplicatedMutationInput,
} from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import {
  AST_MUTATION_SQL,
  LOCAL_WRITE_CAPTURE,
  type MutationRegistrySource,
  peekMutationRegistry,
  resolveMutationRegistry,
} from './framework-options';
import { type ReplayedChange, storeReplayedRows } from './optimistic-own-rows';

type Replay = (db: SqlTx) => Promise<void>;

const MAX_REDO_STATEMENTS = 128;
const IDS_PER_WRITE = 200;
const MUTATING_SQL = /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i;

type SavepointState = {
  open: boolean;
  readonly redo: Array<() => Promise<unknown>>;
  readonly record: SqlTx;
};

async function replayOneWrite(
  tx: SqlTx,
  write: Replay,
  state: SavepointState
): Promise<void> {
  if (!state.open) {
    await tx.run(raw('SAVEPOINT sync_engine_rebase'));
    state.open = true;
  }
  const start = state.redo.length;
  let refused = false;
  try {
    await write(state.record);
  } catch (error) {
    if (!isMutationError(error)) throw error;
    await tx.run(raw('ROLLBACK TO SAVEPOINT sync_engine_rebase'));
    state.redo.length = start;
    for (const statement of state.redo) await statement();
    refused = true;
  }
  if (refused || state.redo.length >= MAX_REDO_STATEMENTS) {
    await tx.run(raw('RELEASE SAVEPOINT sync_engine_rebase'));
    state.open = false;
    state.redo.length = 0;
  }
}

export async function replayWithSavepoints(
  tx: SqlTx,
  writes: readonly Replay[]
): Promise<void> {
  const redo: Array<() => Promise<unknown>> = [];
  const record: SqlTx = {
    async query(q) {
      const rows = await tx.query(q);
      if (MUTATING_SQL.test(q.sql)) redo.push(() => tx.query(q));
      return rows;
    },
    async run(q) {
      const result = await tx.run(q);
      redo.push(() => tx.run(q));
      return result;
    },
  };
  const state: SavepointState = { open: false, redo, record };
  for (const write of writes) {
    await replayOneWrite(tx, write, state);
  }
  if (state.open) await tx.run(raw('RELEASE SAVEPOINT sync_engine_rebase'));
}

export type PendingMutation = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly created_at: string;
  readonly optimistic_writes: number | string | null;
};

type RebaseDeps = {
  readonly db: SqlClient;
  readonly registry: MutationRegistrySource;
  readonly env: MutationEnv;
  readonly clientId: string;
};

type RunnablePending = {
  readonly id: string;
  readonly mutation: ReplicatedMutationInput<unknown>;
  readonly value: unknown;
  readonly env: MutationEnv;
};

const preloadedPending = new WeakMap<object, readonly PendingMutation[]>();

export function setPreloadedPending(
  tx: object,
  pending: readonly PendingMutation[]
): void {
  preloadedPending.set(tx, pending);
}

export function readPendingMutations(
  tx: SqlClient,
  clientId: string,
  replay: 'all' | 'marked' = 'all'
): Promise<PendingMutation[]> {
  return tx.query(sql<PendingMutation>`
    SELECT id, name, args, created_at, optimistic_writes
    FROM sync_engine_mutations
    WHERE client_id = ${clientId}
      AND deleted_at IS NULL
    ${replay === 'marked' ? sql`AND cache_replay_required = 1` : sql``}
    ORDER BY seq ASC
  `);
}

export function consumePreloadedPending(
  tx: object,
  replay: 'all' | 'marked'
): readonly PendingMutation[] | undefined {
  if (replay !== 'all') return undefined;
  const loaded = preloadedPending.get(tx);
  if (loaded !== undefined) preloadedPending.delete(tx);
  return loaded;
}

export async function prepareRebaseDeps(
  deps: Pick<RebaseDeps, 'db' | 'registry' | 'clientId'>,
  replay: 'all' | 'marked' = 'all'
): Promise<void> {
  if (
    LOCAL_WRITE_CAPTURE.peek() !== undefined &&
    peekMutationRegistry(deps.registry) !== undefined
  ) {
    return;
  }
  const pending = await deps.db.query(sql<{ readonly hit: number }>`
    SELECT 1 AS hit
    FROM sync_engine_mutations
    WHERE client_id = ${deps.clientId}
      AND deleted_at IS NULL
    ${replay === 'marked' ? sql`AND cache_replay_required = 1` : sql``}
    LIMIT 1
  `);
  if (pending.length === 0) return;
  await Promise.all([
    resolveMutationRegistry(deps.registry),
    LOCAL_WRITE_CAPTURE.load(),
  ]);
}

async function collectRunnablePending(
  pending: readonly PendingMutation[],
  deps: Pick<RebaseDeps, 'registry' | 'env'>
): Promise<readonly RunnablePending[]> {
  const registry = await resolveMutationRegistry(deps.registry);
  const runnable: RunnablePending[] = [];
  for (const row of pending) {
    const mutation = Object.hasOwn(registry, row.name)
      ? registry[row.name]
      : undefined;
    if (mutation === undefined || mutation.execution === 'server') continue;
    let rawArgs: unknown;
    try {
      rawArgs = JSON.parse(row.args);
    } catch {
      continue;
    }
    const parsed = await parseStandardSchema(mutation.args, rawArgs);
    if (!parsed.ok) continue;
    runnable.push({
      id: row.id,
      mutation,
      value: parsed.value,
      env: { ...deps.env, now: () => new Date(row.created_at) },
    });
  }
  return runnable;
}

async function countAsWriters(
  tx: SqlClient,
  pending: readonly PendingMutation[],
  replayed: readonly ReplayedChange[]
): Promise<void> {
  const writers = new Set(
    replayed.flatMap(({ id, capture }) =>
      capture.tables.length > 0 ? [id] : []
    )
  );
  const wroteNothingBefore = pending.flatMap(
    ({ id, optimistic_writes: wrote }) =>
      writers.has(id) && wrote !== null && Number(wrote) === 0 ? [id] : []
  );
  if (wroteNothingBefore.length === 0) return;
  await runSqlChunks(wroteNothingBefore, IDS_PER_WRITE, async (ids) => {
    await tx.run(sql`
      UPDATE sync_engine_mutations SET optimistic_writes = 1
      WHERE id IN (${join(ids)}) AND optimistic_writes = 0
    `);
  });
}

export async function replayPendingMutations(args: {
  readonly tx: SqlClient;
  readonly deps: Pick<RebaseDeps, 'registry' | 'env' | 'clientId'>;
  readonly pending: readonly PendingMutation[];
  readonly changed: Set<string>;
  readonly replay?: 'all' | 'marked';
}): Promise<void> {
  const { tx, deps, pending, changed, replay = 'all' } = args;
  const runnable = await collectRunnablePending(pending, deps);
  if (runnable.length > 0) {
    const { wrapMutationDbWithFallback } = await LOCAL_WRITE_CAPTURE.load();
    const replayed: ReplayedChange[] = [];
    const writes: Array<(db: SqlTx) => Promise<void>> = runnable.map(
      ({ id, mutation, value, env }) =>
        async (db) => {
          const wrapped = wrapMutationDbWithFallback(db, env, () =>
            AST_MUTATION_SQL.load()
          );
          await mutation.run({ tx: wrapped.tx, env }, value);
          const capture = wrapped.getCapture();
          for (const table of capture.tables) changed.add(table);
          replayed.push({ id, capture });
        }
    );
    await replayWithSavepoints(tx, writes);
    await storeReplayedRows(tx, replayed, deps.env.now().toISOString());
    await countAsWriters(tx, pending, replayed);
  }
  if (replay === 'marked' && pending.length > 0) {
    await tx.run(sql`UPDATE sync_engine_mutations SET cache_replay_required = NULL
      WHERE client_id = ${deps.clientId} AND cache_replay_required = 1 AND deleted_at IS NULL`);
  }
}
