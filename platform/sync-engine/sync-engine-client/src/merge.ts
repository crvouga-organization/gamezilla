import { assert } from '@platform/assert-shared/singleton';
import { ATTR } from '@platform/observability-shared/attributes';
import {
  activeSpan,
  observeSync,
  observeSyncNow,
} from '@platform/observability-shared/span';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import {
  deniedSnapshotWrite,
  readSnapshotRow,
  type SnapshotKind,
  upsertSnapshot,
} from '@platform/sync-engine-snapshots-client/query-snapshots';
import {
  isPackedTables,
  tableCounts,
  unpackTables,
} from '@platform/sync-engine-wire-client/query-wire-response';
import { mergeGateFor, tryMergeProgram } from './merge-preparation';
import type {
  LocalMergeInput,
  MergeApplierDeps,
  MergeFullInput,
} from './merge-upsert';
import {
  assertCompleteNewRowImages,
  bindTxToDb,
  filterRowImageTables,
  pendingForegroundWrites,
  prefetchTableColumns,
  startMergeTables,
} from './merge-upsert';
import { clearOptimisticPeerRows } from './optimistic-peer-rows';
import {
  consumePreloadedPending,
  prepareRebaseDeps,
  readPendingMutations,
  replayPendingMutations,
  setPreloadedPending,
} from './replay-savepoint';
import {
  applyFullMergeTx,
  applyResultSnapshotTx,
  assertMergeRowIds,
  chunkEntityTables,
  MERGE_WRITE_CHUNK_ROWS,
  prepareBulkMerge,
  type ResultMergeInput,
  SNAPSHOT_TABLES,
  sliceEntityTables,
} from './result-merge';
import {
  type RowPush,
  readPushTarget,
  startOutdateAnswersBefore,
} from './scope-progress';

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

async function rebasePending(
  tx: SqlClient,
  deps: Pick<MergeApplierDeps, 'registry' | 'env' | 'clientId'>,
  changed: Set<string>,
  replay: 'all' | 'marked' = 'all'
): Promise<boolean> {
  const pending =
    consumePreloadedPending(tx, replay) ??
    (await readPendingMutations(tx, deps.clientId, replay));
  activeSpan()?.setAttribute(ATTR.APP_SYNC_BATCH_SIZE, pending.length);
  if (pending.length === 0) return false;
  for (const row of pending) {
    assert.ok(row.id.length > 0, 'sync_engine_mutations id must be non-empty');
    assert.ok(
      row.name.length > 0,
      'sync_engine_mutations name must be non-empty'
    );
  }
  await replayPendingMutations({ tx, deps, pending, changed, replay });
  return true;
}

export type { MergeApplierDeps, MergeFullInput } from './merge-upsert';

export { touchScopeMeta } from './scope-progress';

export async function reapplyPendingAfterWipe(
  deps: MergeApplierDeps,
  replay: 'all' | 'marked' = 'all'
): Promise<void> {
  await withMergeSingleFlight(deps.db, async () => {
    if (await tryMergeProgram(deps, { kind: 'wipe', replay })) return;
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

async function runMerge(
  deps: MergeApplierDeps,
  input: MergeFullInput
): Promise<'applied' | 'stale'> {
  const span = activeSpan();
  if (span) {
    const counts = isPackedTables(input.tables)
      ? input.tables
      : tableCounts(input.tables);
    span.setAttribute(ATTR.APP_SYNC_ROWS, counts.rowCount);
    span.setAttribute(ATTR.APP_SYNC_TABLES, counts.tableCount);
  }
  const { isCurrent: _current, onRebasedPending: _pending, ...wire } = input;
  const remote = await tryMergeProgram(
    deps,
    { kind: 'full', input: wire },
    input
  );
  if (remote) return remote;
  const unpacked = isPackedTables(input.tables)
    ? await unpackTables(input.tables, input)
    : input.tables;
  if (input.mergePhase === undefined) assertMergeRowIds(unpacked);
  const tables =
    input.mergePhase === 'apply' &&
    input.rowOffset !== undefined &&
    input.rowLimit !== undefined
      ? sliceEntityTables(unpacked, input.rowOffset, input.rowLimit)
      : unpacked;
  return mergeLocal(deps, { ...input, tables });
}

async function applyLocalMerge(
  deps: MergeApplierDeps,
  input: LocalMergeInput,
  accumulated?: Set<string>
): Promise<'applied' | 'stale'> {
  let applied = false;
  const changed = accumulated ?? new Set<string>();
  const nonEmptyTables = Object.entries(input.tables)
    .filter(([, rows]) => rows.length > 0)
    .map(([table]) => table);
  if (input.mergePhase !== 'apply') await prepareRebaseDeps(deps);
  const prepared =
    input.mergePhase === 'finish' || input.isCurrent?.() === false
      ? undefined
      : await prepareBulkMerge(deps.db, input.tables, deps.env.now);
  await deps.db.transaction(async (tx) => {
    const wrote = await applyFullMergeTx({
      prepared,
      tx,
      deps,
      input,
      nonEmptyTables,
      changed,
    });
    if (!wrote) return;
    if (input.mergePhase !== 'apply') {
      const rebased = await observeSync('rebase', () =>
        rebasePending(tx, deps, changed)
      );
      if (rebased) input.onRebasedPending?.();
    }
    applied = true;
  });
  if (!applied) return 'stale';
  if (input.mergePhase === undefined) {
    observeSyncNow('notify', () => deps.bus.emit([...changed]));
  }
  return 'applied';
}

async function mergeChunkedLocal(
  deps: MergeApplierDeps,
  input: LocalMergeInput
): Promise<'applied' | 'stale'> {
  if (input.isCurrent?.() === false) return 'stale';
  assertMergeRowIds(input.tables);
  await prepareBulkMerge(deps.db, input.tables, deps.env.now);
  const changed = new Set<string>();
  for (const tables of chunkEntityTables(
    input.tables,
    MERGE_WRITE_CHUNK_ROWS
  )) {
    const applied = await applyLocalMerge(
      deps,
      { ...input, tables, mergePhase: 'apply' },
      changed
    );
    if (applied === 'stale') return 'stale';
    const writes = pendingForegroundWrites(deps.db);
    if (writes !== undefined) await writes;
  }
  const finished = await applyLocalMerge(
    deps,
    { ...input, mergePhase: 'finish' },
    changed
  );
  if (finished === 'applied') {
    for (const table of Object.keys(input.tables)) changed.add(table);
    observeSyncNow('notify', () => deps.bus.emit([...changed]));
  }
  return finished;
}

async function mergeLocal(
  deps: MergeApplierDeps,
  input: LocalMergeInput
): Promise<'applied' | 'stale'> {
  if (
    input.mergePhase === undefined &&
    tableCounts(input.tables).rowCount > MERGE_WRITE_CHUNK_ROWS
  ) {
    return mergeChunkedLocal(deps, input);
  }
  return applyLocalMerge(deps, input);
}

export async function applyFullMerge(
  deps: MergeApplierDeps,
  input: MergeFullInput
): Promise<'applied' | 'stale'> {
  return withMergeSingleFlight(deps.db, () => runMerge(deps, input));
}

async function writeRowImagesWave(args: {
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly filtered: Readonly<Record<string, readonly QueryRow[]>>;
  readonly tableCols: ReadonlyMap<string, readonly string[]>;
  readonly hasPending: boolean;
  readonly push: RowPush | undefined;
  readonly target: Awaited<ReturnType<typeof readPushTarget>> | undefined;
  readonly changed: Set<string>;
}): Promise<void> {
  const { tx, deps, filtered, tableCols, hasPending, push, target, changed } =
    args;
  const nowIso = deps.env.now().toISOString();
  const baseWrites: Promise<unknown>[] = [
    ...startMergeTables({
      tx,
      env: deps.env,
      tables: filtered,
      changed,
      skipInvalidIds: true,
      tableCols,
    }),
    clearOptimisticPeerRows(tx, filtered, nowIso),
  ];
  if (!hasPending) {
    const wave = Promise.all([
      ...baseWrites,
      ...startOutdateAnswersBefore(tx, push, target, nowIso),
    ]);
    schedulePipelinedCommit(tx);
    await wave;
    await observeSync('rebase', () => rebasePending(tx, deps, changed));
    return;
  }
  await Promise.all(baseWrites);
  await observeSync('rebase', () => rebasePending(tx, deps, changed));
  const tail = Promise.all(startOutdateAnswersBefore(tx, push, target, nowIso));
  schedulePipelinedCommit(tx);
  await tail;
}

async function validateRowImages(
  tx: SqlClient,
  nonEmptyEntries: ReturnType<typeof filterRowImageTables>['nonEmptyEntries']
) {
  const checks: Promise<unknown>[] = [];
  for (const [table, rows] of nonEmptyEntries) {
    checks.push(
      observeSync(
        'validate',
        () => assertCompleteNewRowImages(tx, table, rows),
        { [ATTR.APP_SYNC_BATCH_SIZE]: rows.length }
      )
    );
  }
  await Promise.all(checks);
}

export async function applyRowImages(
  deps: MergeApplierDeps,
  tables: Readonly<Record<string, readonly QueryRow[]>>,
  push?: RowPush
): Promise<'applied' | 'stale'> {
  return withMergeSingleFlight(deps.db, async () => {
    const remote = await tryMergeProgram(deps, {
      kind: 'images',
      tables,
      push,
    });
    if (remote) return remote;
    let applied = false;
    const { filtered, nonEmptyEntries } = filterRowImageTables(
      deps.env.deviceId,
      tables
    );
    await prepareRebaseDeps(deps);
    const changed = new Set<string>();
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      const [target, tableCols, pending] = await Promise.all([
        push === undefined
          ? Promise.resolve(undefined)
          : readPushTarget(tx, push),
        prefetchTableColumns(
          tx,
          nonEmptyEntries.map(([table]) => table)
        ),
        readPendingMutations(tx, deps.clientId),
      ]);
      if (target?.overtaken === true) return;
      if (nonEmptyEntries.length) await validateRowImages(tx, nonEmptyEntries);
      setPreloadedPending(tx, pending);
      await writeRowImagesWave({
        tx,
        deps,
        filtered,
        tableCols,
        hasPending: pending.length > 0,
        push,
        target,
        changed,
      });
      applied = true;
    });
    if (changed.size > 0)
      observeSyncNow('notify', () => deps.bus.emit([...changed]));
    return applied ? 'applied' : 'stale';
  });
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

export type { ResultMergeInput } from './result-merge';

export async function applyResultSnapshot(
  deps: SnapshotDeps,
  input: ResultMergeInput
): Promise<'applied' | 'stale'> {
  return withMergeSingleFlight(deps.db, async () => {
    const remote = await tryMergeProgram(deps, { kind: 'result', input });
    if (remote) return remote;
    const evicted = await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      return applyResultSnapshotTx(tx, input, deps.env.now);
    });
    if (!evicted) return 'stale';
    deps.bus.emit(SNAPSHOT_TABLES);
    return 'applied';
  });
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
    if (await tryMergeProgram(deps, { kind: 'deny', args })) return;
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
          SET deleted_at = ${nowIso}, updated_at = ${nowIso},
              last_positions = NULL, last_bookmark = NULL
          WHERE scope_hash = ${args.scopeHash} AND deleted_at IS NULL
        `),
      ]);
      schedulePipelinedCommit(tx);
      await writes;
    });
    deps.bus.emit(SNAPSHOT_TABLES);
  });
}
