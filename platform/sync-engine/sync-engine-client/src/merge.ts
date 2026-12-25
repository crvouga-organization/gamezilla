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
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryRow,
  ResultSnapshotWire,
} from '@platform/sync-engine-shared/v2';
import type { SnapshotKind } from '@platform/sync-engine-snapshots-client/query-snapshots';
import {
  deniedSnapshotWrite,
  entitySnapshotWrite,
  readSnapshotRow,
  resultSnapshotWrite,
  upsertSnapshot,
} from '@platform/sync-engine-snapshots-client/query-snapshots';
import type {
  RetainedResult,
  RetentionLimits,
} from '@platform/sync-engine-snapshots-client/result-retention';
import {
  chooseEvictions,
  deleteEvictedResults,
  readRetainedResults,
} from '@platform/sync-engine-snapshots-client/result-retention';
import { prepareBulkMerge, type PreparedTables } from './merge-preparation';
import type { MutationRegistrySource } from './framework-options';
import {
  assertCompleteNewRowImages,
  bindTxToDb,
  filterRowImageTables,
  prefetchTableColumns,
  startMergeTables,
} from './merge-upsert';
import {
  clearOptimisticPeerRows,
  hasActivePeerMarkers,
  healOptimisticPeerOrphans,
} from './optimistic-peer-rows';
import {
  consumePreloadedPending,
  prepareRebaseDeps,
  readPendingMutations,
  replayPendingMutations,
  setPreloadedPending,
} from './replay-savepoint';
import {
  type Held,
  isOutdated,
  movedPast,
  type RowPush,
  readHeldOf,
  readPushTarget,
  startOutdateAnswersBefore,
} from './scope-progress';
import type { TableChangeBus } from './table-change-bus';

export type MergeFullInput = {
  readonly scopeHash: string;
  readonly queryName?: string;
  readonly checkpoint: string;
  readonly heldWhenAsked?: Held | undefined;
  readonly keepHeldRows?: boolean;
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

function startFullMergeWrites(args: {
  readonly prepared: PreparedTables | undefined;
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly input: MergeFullInput;
  readonly checkpoint: string;
  readonly nowIso: string;
  readonly changed: Set<string>;
  readonly tableCols: ReadonlyMap<string, readonly string[]>;
}): Promise<unknown> {
  const { tx, deps, input, checkpoint, nowIso, changed, tableCols } = args;
  const writes: Promise<unknown>[] = [
    ...startMergeTables({
      tx,
      env: deps.env,
      tables: input.tables,
      prepared: args.prepared,
      changed,
      tableCols,
      ...(input.keepHeldRows === true ? { keepHeldRows: true } : {}),
    }),
    touchScopeMeta(tx, { ...input, checkpoint }, deps.env.now),
  ];
  if (input.queryName !== undefined) {
    writes.push(
      upsertSnapshot(
        tx,
        entitySnapshotWrite({
          scope: input.scopeHash,
          queryName: input.queryName,
          checkpoint,
          hash: input.hash,
          validatedAt: nowIso,
        }),
        nowIso
      ).then(() => {
        changed.add('sync_engine_query_snapshots');
      })
    );
  }
  return Promise.all(writes);
}

async function applyFullMergeTx(args: {
  readonly prepared: PreparedTables | undefined;
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly input: MergeFullInput;
  readonly nonEmptyTables: readonly string[];
  readonly changed: Set<string>;
}): Promise<boolean> {
  const { tx, deps, input, nonEmptyTables, changed } = args;
  bindTxToDb(tx, deps.db);
  if (input.isCurrent?.() === false) return false;
  const [held, tableCols, hasMarkers, pending] = await Promise.all([
    readHeldOf(tx, input.scopeHash, input.queryName),
    prefetchTableColumns(tx, nonEmptyTables),
    hasActivePeerMarkers(tx),
    readPendingMutations(tx, deps.clientId),
  ]);
  if (isOutdated(input, held)) return false;
  const checkpoint = movedPast(input.checkpoint, held.checkpoint);
  if (input.isCurrent?.() === false) return false;
  setPreloadedPending(tx, pending);
  const nowIso = deps.env.now().toISOString();
  const writes = startFullMergeWrites({
    prepared: args.prepared,
    tx,
    deps,
    input,
    checkpoint,
    nowIso,
    changed,
    tableCols,
  });
  if (!hasMarkers && pending.length === 0) schedulePipelinedCommit(tx);
  await writes;
  if (hasMarkers) {
    for (const table of await healOptimisticPeerOrphans(
      tx,
      input.tables,
      nowIso,
      { hasMarkers: true }
    )) {
      changed.add(table);
    }
  }
  return true;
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
  const nonEmptyTables = Object.entries(input.tables)
    .filter(([, rows]) => rows.length > 0)
    .map(([table]) => table);
  await prepareRebaseDeps(deps);
  const prepared =
    input.isCurrent?.() === false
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

export async function applyRowImages(
  deps: MergeApplierDeps,
  tables: Readonly<Record<string, readonly QueryRow[]>>,
  push?: RowPush
): Promise<'applied' | 'stale'> {
  let applied = false;
  const { filtered, nonEmptyEntries } = filterRowImageTables(
    deps.env.deviceId,
    tables
  );
  await withMergeSingleFlight(deps.db, async () => {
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
      if (nonEmptyEntries.length > 0) {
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

function retainedAfterUpsert(
  retained: readonly RetainedResult[],
  next: RetainedResult
): readonly RetainedResult[] {
  return [
    ...retained.filter((row) => row.scope_hash !== next.scope_hash),
    next,
  ];
}

export async function applyResultSnapshot(
  deps: SnapshotDeps,
  input: ResultMergeInput
): Promise<'applied' | 'stale'> {
  let applied = false;
  await withMergeSingleFlight(deps.db, async () => {
    await deps.db.transaction(async (tx) => {
      bindTxToDb(tx, deps.db);
      if (!input.isCurrent()) return;
      const [held, stored, retained] = await Promise.all([
        readHeldOf(tx, input.scopeHash, input.queryName),
        readSnapshotRow(tx, input.scopeHash),
        readRetainedResults(tx),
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
      const evicted = chooseEvictions(
        retainedAfterUpsert(retained, {
          scope_hash: write.scope_hash,
          retention: write.retention,
          bytes: write.bytes,
          last_read_at: stored?.last_read_at ?? nowIso,
          validated_at: write.validated_at,
        }),
        input.pinned(),
        input.limits
      );
      const writes = Promise.all([
        upsertSnapshot(tx, write, nowIso),
        touchScopeMeta(tx, { ...input, checkpoint }, deps.env.now),
        deleteEvictedResults(tx, evicted),
      ]);
      schedulePipelinedCommit(tx);
      await writes;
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
