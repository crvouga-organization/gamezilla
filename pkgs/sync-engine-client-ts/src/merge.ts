import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import {
  activeSpan,
  observeSync,
  observeSyncNow,
} from '@pkgs/observability-root-shared-ts/span';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { runSqlChunks } from '@pkgs/sql-root-shared-ts/sql-batches';
import type {
  MutationEnv,
  MutationRegistry,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { raiseScopeCheckpoints } from '@pkgs/sync-engine-shared-ts/push-applied';
import { parseStandardSchema } from '@pkgs/sync-engine-shared-ts/standard-schema';
import type {
  QueryRow,
  ResultSnapshotWire,
} from '@pkgs/sync-engine-shared-ts/v2';
import type { SnapshotKind } from '@pkgs/sync-engine-snapshots-client-ts/query-snapshots';
import {
  deniedSnapshotWrite,
  entitySnapshotWrite,
  readSnapshotRow,
  resultSnapshotWrite,
  upsertSnapshot,
} from '@pkgs/sync-engine-snapshots-client-ts/query-snapshots';
import type { RetentionLimits } from '@pkgs/sync-engine-snapshots-client-ts/result-retention';
import { evictRetainedResults } from '@pkgs/sync-engine-snapshots-client-ts/result-retention';
import {
  AST_MUTATION_SQL,
  LOCAL_WRITE_CAPTURE,
} from './create-mutation-client';
import {
  type MutationRegistrySource,
  peekMutationRegistry,
  resolveMutationRegistry,
} from './framework-options';
import {
  assertCompleteNewRowImages,
  bindTxToDb,
  isValidTableName,
  mergeTable,
} from './merge-upsert';
import {
  clearOptimisticPeerRows,
  healOptimisticPeerOrphans,
} from './optimistic-peer-rows';
import { replayWithSavepoints } from './replay-savepoint';
import {
  type Held,
  isOutdated,
  movedPast,
  NAMES_PER_WRITE,
  outdateFirstAnswers,
  type PushTarget,
  type RowPush,
  readHeldOf,
  readPushTarget,
} from './scope-progress';
import type { TableChangeBus } from './table-change-bus';

export type MergeFullInput = {
  readonly scopeHash: string;
  readonly queryName?: string;
  readonly checkpoint: string;
  readonly heldWhenAsked?: Held | undefined;
  readonly hash: string;
  readonly tables: Readonly<Record<string, readonly QueryRow[]>>;
  readonly isCurrent?: () => boolean;
  readonly onRebasedPending?: () => void;
};

export type MergeApplierDeps = {
  readonly db: SqlClient;
  readonly registry: MutationRegistrySource;
  readonly env: MutationEnv;
  readonly bus: TableChangeBus;
  readonly clientId: string;
};

type MergeGate = { chain: Promise<void> };
const mergeGates = new WeakMap<object, MergeGate>();

function mergeGateFor(db: object): MergeGate {
  const existing = mergeGates.get(db);
  if (existing !== undefined) return existing;
  const created: MergeGate = { chain: Promise.resolve() };
  mergeGates.set(db, created);
  return created;
}

export async function withMergeSingleFlight<T>(
  db: object,
  write: () => Promise<T>
): Promise<T> {
  const gate = mergeGateFor(db);
  const previous = gate.chain;
  const ready = observeSync('queue', () => previous);
  const execute = () => observeSync('merge', write);
  const run = ready.then(execute, execute);
  gate.chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function touchScopeMeta(
  tx: SqlClient,
  input: Pick<MergeFullInput, 'scopeHash' | 'checkpoint' | 'hash'>,
  now: () => Date
): Promise<void> {
  const nowIso = now().toISOString();
  await tx.run(sql`
    INSERT INTO sync_engine_scope_meta (
      id, scope_hash, last_active_at, last_checkpoint, last_hash,
      created_at, updated_at, deleted_at
    )
    VALUES (
      ${input.scopeHash},
      ${input.scopeHash},
      ${nowIso},
      ${input.checkpoint},
      ${input.hash},
      ${nowIso},
      ${nowIso},
      ${null}
    )
    ON CONFLICT (id) DO UPDATE SET
      last_checkpoint = excluded.last_checkpoint,
      last_hash = excluded.last_hash,
      last_active_at = excluded.last_active_at,
      updated_at = excluded.updated_at,
      deleted_at = NULL
  `);
}

type PendingMutation = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly created_at: string;
};

async function prepareRebaseDeps(
  deps: Pick<MergeApplierDeps, 'db' | 'registry' | 'clientId'>,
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

type RunnablePending = {
  readonly mutation: MutationRegistry[string];
  readonly value: unknown;
  readonly env: MutationEnv;
};

async function collectRunnablePending(
  pending: readonly PendingMutation[],
  deps: Pick<MergeApplierDeps, 'registry' | 'env'>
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

async function rebasePending(
  tx: SqlClient,
  deps: Pick<MergeApplierDeps, 'registry' | 'env' | 'clientId'>,
  changed: Set<string>,
  replay: 'all' | 'marked' = 'all'
): Promise<boolean> {
  const pending = await tx.query(sql<PendingMutation>`
    SELECT id, name, args, created_at
    FROM sync_engine_mutations
    WHERE client_id = ${deps.clientId}
      AND deleted_at IS NULL
    ${replay === 'marked' ? sql`AND cache_replay_required = 1` : sql``}
    ORDER BY seq ASC
  `);
  activeSpan()?.setAttribute(ATTR.APP_SYNC_BATCH_SIZE, pending.length);
  if (pending.length === 0) return false;
  for (const row of pending) {
    assert.ok(row.id.length > 0, 'sync_engine_mutations id must be non-empty');
    assert.ok(
      row.name.length > 0,
      'sync_engine_mutations name must be non-empty'
    );
  }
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
  return pending.length > 0;
}

export async function reapplyPendingAfterWipe(
  deps: MergeApplierDeps,
  replay: 'all' | 'marked' = 'all'
): Promise<void> {
  await withMergeSingleFlight(deps.db, async () => {
    await prepareRebaseDeps(deps, replay);
    const changed = new Set<string>();
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      await observeSync('rebase', () =>
        rebasePending(tx, deps, changed, replay)
      );
    });
    if (changed.size > 0)
      observeSyncNow('notify', () => deps.bus.emit([...changed]));
  });
}

async function mergeInputTables(
  tx: SqlClient,
  deps: MergeApplierDeps,
  input: MergeFullInput,
  changed: Set<string>
): Promise<void> {
  for (const [table, rows] of Object.entries(input.tables)) {
    if (await mergeTable({ tx, table, rows, env: deps.env })) {
      changed.add(table);
    }
  }
  for (const table of await healOptimisticPeerOrphans(
    tx,
    input.tables,
    deps.env.now().toISOString()
  )) {
    changed.add(table);
  }
}

async function runMerge(
  deps: MergeApplierDeps,
  input: MergeFullInput
): Promise<'applied' | 'stale'> {
  activeSpan()?.setAttribute(
    ATTR.APP_SYNC_ROWS,
    Object.values(input.tables).reduce((sum, rows) => sum + rows.length, 0)
  );
  activeSpan()?.setAttribute(
    ATTR.APP_SYNC_TABLES,
    Object.keys(input.tables).length
  );
  let applied = false;
  const changed = new Set<string>();
  await prepareRebaseDeps(deps);
  await deps.db.transaction(async (tx) => {
    bindTxToDb(tx, deps.db);
    if (input.isCurrent?.() === false) return;
    const held = await readHeldOf(tx, input.scopeHash, input.queryName);
    if (isOutdated(input, held)) return;
    const checkpoint = movedPast(input.checkpoint, held.checkpoint);
    if (input.isCurrent?.() === false) return;
    await mergeInputTables(tx, deps, input, changed);
    await touchScopeMeta(tx, { ...input, checkpoint }, deps.env.now);
    if (input.queryName !== undefined) {
      await upsertSnapshot(
        tx,
        entitySnapshotWrite({
          scope: input.scopeHash,
          queryName: input.queryName,
          checkpoint,
          hash: input.hash,
          validatedAt: deps.env.now().toISOString(),
        }),
        deps.env.now().toISOString()
      );
      changed.add('sync_engine_query_snapshots');
    }
    const rebased = await observeSync('rebase', () =>
      rebasePending(tx, deps, changed)
    );
    if (rebased) input.onRebasedPending?.();
    applied = true;
  });
  if (!applied) return 'stale';
  observeSyncNow('notify', () => deps.bus.emit([...changed]));
  return 'applied';
}

export async function applyFullMerge(
  deps: MergeApplierDeps,
  input: MergeFullInput
): Promise<'applied' | 'stale'> {
  return withMergeSingleFlight(deps.db, () => runMerge(deps, input));
}

function filterDeviceOwnedRows(
  deps: MergeApplierDeps,
  rows: readonly QueryRow[]
): readonly QueryRow[] {
  if (rows.length === 0) return rows;
  const sample = rows[0];
  if (sample === undefined || !('device_id' in sample)) return rows;
  return rows.filter((row) => {
    const owner = row['device_id'];
    return typeof owner !== 'string' || owner === deps.env.deviceId;
  });
}

async function outdateAnswersBefore(
  tx: SqlClient,
  push: RowPush | undefined,
  target: PushTarget | undefined,
  now: () => Date
): Promise<void> {
  if (push === undefined || target?.checkpoint === undefined) return;
  await raiseScopeCheckpoints(
    tx,
    push.scopes.map(({ scope }) => scope),
    target.checkpoint,
    { now: () => now().getTime() }
  );
  const change = `${push.topic}#${push.pushSeq}`;
  const at = now().toISOString();
  await runSqlChunks(target.unloaded, NAMES_PER_WRITE, async (names) => {
    await tx.run(outdateFirstAnswers(names, change, at));
  });
}

export async function applyRowImages(
  deps: MergeApplierDeps,
  tables: Readonly<Record<string, readonly QueryRow[]>>,
  push?: RowPush
): Promise<'applied' | 'stale'> {
  let applied = false;
  const filtered: Record<string, readonly QueryRow[]> = {};
  for (const [table, rows] of Object.entries(tables)) {
    if (!isValidTableName(table)) continue;
    filtered[table] = filterDeviceOwnedRows(deps, rows);
  }
  await withMergeSingleFlight(deps.db, async () => {
    await prepareRebaseDeps(deps);
    const changed = new Set<string>();
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      const target =
        push === undefined ? undefined : await readPushTarget(tx, push);
      if (target?.overtaken === true) return;
      for (const [table, rows] of Object.entries(filtered)) {
        if (rows.length === 0) continue;
        await observeSync(
          'validate',
          () => assertCompleteNewRowImages(tx, table, rows),
          { [ATTR.APP_SYNC_BATCH_SIZE]: rows.length }
        );
        const ok = await mergeTable({
          tx,
          table,
          rows,
          env: deps.env,
          skipInvalidIds: true,
        });
        if (ok) changed.add(table);
      }
      await clearOptimisticPeerRows(tx, filtered, deps.env.now().toISOString());
      await observeSync('rebase', () => rebasePending(tx, deps, changed));
      await outdateAnswersBefore(tx, push, target, deps.env.now);
      applied = true;
    });
    if (changed.size > 0)
      observeSyncNow('notify', () => deps.bus.emit([...changed]));
  });
  return applied ? 'applied' : 'stale';
}

export async function detachScope(
  deps: Pick<MergeApplierDeps, 'db' | 'bus' | 'env'>,
  scopeHash: string
): Promise<void> {
  const nowIso = deps.env.now().toISOString();
  await withMergeSingleFlight(deps.db, async () => {
    await deps.db.run(sql`
      UPDATE sync_engine_scope_meta
      SET deleted_at = ${nowIso}, updated_at = ${nowIso}
      WHERE scope_hash = ${scopeHash}
        AND deleted_at IS NULL
    `);
    observeSyncNow('notify', () => deps.bus.emit(['sync_engine_scope_meta']));
  });
}

type SnapshotDeps = Pick<MergeApplierDeps, 'db' | 'bus' | 'env'>;

export type ResultMergeInput = {
  readonly scopeHash: string;
  readonly queryName: string;
  readonly retention: string;
  readonly checkpoint: string;
  readonly heldWhenAsked?: Held | undefined;
  readonly hash: string;
  readonly result: ResultSnapshotWire;
  readonly isCurrent: () => boolean;
  readonly pinned: () => ReadonlySet<string>;
  readonly limits: RetentionLimits;
};

const SNAPSHOT_TABLES = [
  'sync_engine_query_snapshots',
  'sync_engine_scope_meta',
];

export async function applyResultSnapshot(
  deps: SnapshotDeps,
  input: ResultMergeInput
): Promise<'applied' | 'stale'> {
  let applied = false;
  await withMergeSingleFlight(deps.db, async () => {
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      if (!input.isCurrent()) return;
      const [held, stored] = await Promise.all([
        readHeldOf(tx, input.scopeHash, input.queryName),
        readSnapshotRow(tx, input.scopeHash),
      ]);
      const known =
        input.heldWhenAsked === undefined && held.checkpoint === null
          ? { ...held, checkpoint: stored?.checkpoint ?? null }
          : held;
      if (isOutdated(input, known)) return;
      const checkpoint = movedPast(input.checkpoint, held.checkpoint);
      const nowIso = deps.env.now().toISOString();
      const write = resultSnapshotWrite({
        scope: input.scopeHash,
        queryName: input.queryName,
        retention: input.retention,
        checkpoint,
        hash: input.hash,
        result: input.result,
        validatedAt: nowIso,
      });
      await Promise.all([
        upsertSnapshot(tx, write, nowIso),
        touchScopeMeta(tx, { ...input, checkpoint }, deps.env.now),
      ]);
      await evictRetainedResults(tx, input.pinned(), input.limits);
      applied = true;
    });
    if (applied) deps.bus.emit(SNAPSHOT_TABLES);
  });
  return applied ? 'applied' : 'stale';
}

export async function denyScope(
  deps: SnapshotDeps,
  args: {
    readonly scopeHash: string;
    readonly queryName: string;
    readonly kind: SnapshotKind;
  }
): Promise<void> {
  const nowIso = deps.env.now().toISOString();
  await withMergeSingleFlight(deps.db, async () => {
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      const existing = await readSnapshotRow(tx, args.scopeHash);
      if (existing?.state === 'denied') return;
      const writes = Promise.all([
        upsertSnapshot(
          tx,
          deniedSnapshotWrite({
            scope: args.scopeHash,
            queryName: args.queryName,
            kind: args.kind,
          }),
          nowIso
        ),
        tx.run(sql`
          UPDATE sync_engine_scope_meta
          SET deleted_at = ${nowIso}, updated_at = ${nowIso}
          WHERE scope_hash = ${args.scopeHash} AND deleted_at IS NULL
        `),
      ]);
      schedulePipelinedCommit(tx);
      await writes;
    });
    deps.bus.emit(SNAPSHOT_TABLES);
  });
}
