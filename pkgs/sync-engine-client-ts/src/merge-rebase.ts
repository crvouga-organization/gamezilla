import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationEnv,
  MutationRegistry,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { parseStandardSchema } from '@pkgs/sync-engine-shared-ts/standard-schema';
import {
  AST_MUTATION_SQL,
  LOCAL_WRITE_CAPTURE,
} from './create-mutation-client';
import {
  type MutationRegistrySource,
  peekMutationRegistry,
  resolveMutationRegistry,
} from './framework-options';
import { replayWithSavepoints } from './replay-savepoint';

export type PendingMutation = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly created_at: string;
};

type RebaseDeps = {
  readonly db: SqlClient;
  readonly registry: MutationRegistrySource;
  readonly env: MutationEnv;
  readonly clientId: string;
};

type RunnablePending = {
  readonly mutation: MutationRegistry[string];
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
    SELECT id, name, args, created_at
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
    if (mutation === undefined) continue;
    let rawArgs: unknown;
    try {
      rawArgs = JSON.parse(row.args);
    } catch {
      continue;
    }
    const parsed = await parseStandardSchema(mutation.args, rawArgs);
    if (!parsed.ok) continue;
    runnable.push({
      mutation,
      value: parsed.value,
      env: { ...deps.env, now: () => new Date(row.created_at) },
    });
  }
  return runnable;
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
    const writes: Array<(db: SqlTx) => Promise<void>> = runnable.map(
      ({ mutation, value, env }) =>
        async (db) => {
          const wrapped = wrapMutationDbWithFallback(db, env, () =>
            AST_MUTATION_SQL.load()
          );
          await mutation.run({ tx: wrapped.tx, env }, value);
          for (const table of wrapped.getCapture().tables) changed.add(table);
        }
    );
    await replayWithSavepoints(tx, writes);
  }
  if (replay === 'marked' && pending.length > 0) {
    await tx.run(sql`UPDATE sync_engine_mutations SET cache_replay_required = NULL
      WHERE client_id = ${deps.clientId} AND cache_replay_required = 1 AND deleted_at IS NULL`);
  }
}
