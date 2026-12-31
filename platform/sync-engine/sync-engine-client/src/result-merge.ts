import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import type {
  QueryRow,
  ResultSnapshotWire,
} from '@platform/sync-engine-shared/v2';
import {
  entitySnapshotWrite,
  readSnapshotRow,
  resultSnapshotWrite,
  upsertSnapshot,
} from '@platform/sync-engine-snapshots-client/query-snapshots';
import {
  chooseEvictions,
  deleteEvictedResults,
  type RetainedResult,
  type RetentionLimits,
  readRetainedResults,
} from '@platform/sync-engine-snapshots-client/result-retention';
import {
  MAX_SQLITE_VARS,
  type MergeBatch,
  type MergeGroup,
  mergePlan,
} from '@platform/sync-engine-wire-client/merge-plan';
import type { EntityTables } from '@platform/sync-engine-wire-client/query-wire-response';
import {
  bindTxToDb,
  type LocalMergeInput,
  type MergeApplierDeps,
  type PreparedTables,
  prefetchTableShapes,
  startMergeTables,
  type TableShapes,
} from './merge-upsert';
import {
  hasActivePeerMarkers,
  healOptimisticPeerOrphans,
} from './optimistic-peer-rows';
import { readPendingMutations, setPreloadedPending } from './replay-savepoint';
import {
  type Held,
  isOutdated,
  movedPast,
  readHeldOf,
  touchScopeMeta,
} from './scope-progress';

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

export const SNAPSHOT_TABLES = [
  'sync_engine_query_snapshots',
  'sync_engine_scope_meta',
];

export const MERGE_WRITE_CHUNK_ROWS = 64;

export function chunkEntityTables(
  tables: EntityTables,
  maxRows: number
): EntityTables[] {
  const chunks: EntityTables[] = [];
  let current: Record<string, QueryRow[]> = {};
  let count = 0;
  const flush = (): void => {
    if (count === 0) return;
    chunks.push(current);
    current = {};
    count = 0;
  };
  for (const [table, rows] of Object.entries(tables)) {
    for (const row of rows) {
      const bucket = current[table] ?? [];
      bucket.push(row);
      current[table] = bucket;
      count += 1;
      if (count >= maxRows) flush();
    }
  }
  flush();
  return chunks;
}

export function sliceEntityTables(
  tables: EntityTables,
  offset: number,
  limit: number
): EntityTables {
  const sliced: Record<string, QueryRow[]> = {};
  let seen = 0;
  for (const [table, rows] of Object.entries(tables)) {
    const next = seen + rows.length;
    if (next <= offset || seen >= offset + limit) {
      seen = next;
      continue;
    }
    const start = Math.max(0, offset - seen);
    const end = Math.min(rows.length, offset + limit - seen);
    sliced[table] = rows.slice(start, end);
    seen = next;
  }
  return sliced;
}

export function assertMergeRowIds(tables: EntityTables): void {
  for (const [table, rows] of Object.entries(tables)) {
    for (const row of rows) {
      const id = row['id'];
      if (typeof id !== 'string' || id.length === 0) {
        assert.fail(`${table}: row id required`);
      }
    }
  }
}

function retainedAfterUpsert(
  retained: readonly RetainedResult[],
  next: RetainedResult
): readonly RetainedResult[] {
  return [
    ...retained.filter((row) => row.scope_hash !== next.scope_hash),
    next,
  ];
}

export async function applyResultSnapshotTx(
  tx: SqlClient,
  input: ResultMergeInput,
  now: () => Date
): Promise<readonly string[] | undefined> {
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
  const nowIso = now().toISOString();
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
    touchScopeMeta(tx, { ...input, checkpoint }, now),
    deleteEvictedResults(tx, evicted),
  ]);
  schedulePipelinedCommit(tx);
  await writes;

  return evicted;
}

function startFullMergeWrites(args: {
  readonly prepared: PreparedTables | undefined;
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly input: LocalMergeInput;
  readonly checkpoint: string;
  readonly nowIso: string;
  readonly changed: Set<string>;
  readonly shapes: TableShapes;
}): Promise<unknown> {
  const { tx, deps, input, checkpoint, nowIso, changed, shapes } = args;
  const writes: Promise<unknown>[] = [
    ...startMergeTables({
      tx,
      env: deps.env,
      tables: input.tables,
      prepared: args.prepared,
      changed,
      shapes,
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

function startFullMergeFinish(args: {
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly input: LocalMergeInput;
  readonly checkpoint: string;
  readonly nowIso: string;
  readonly changed: Set<string>;
}): Promise<unknown> {
  const { tx, deps, input, checkpoint, nowIso, changed } = args;
  const writes: Promise<unknown>[] = [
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

async function applyMergeChunkWrites(args: {
  readonly prepared: PreparedTables | undefined;
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly input: LocalMergeInput;
  readonly changed: Set<string>;
  readonly shapes: TableShapes;
}): Promise<void> {
  const writes = Promise.all(
    startMergeTables({
      tx: args.tx,
      env: args.deps.env,
      tables: args.input.tables,
      prepared: args.prepared,
      changed: args.changed,
      shapes: args.shapes,
      ...(args.input.keepHeldRows === true ? { keepHeldRows: true } : {}),
    })
  );
  schedulePipelinedCommit(args.tx);
  await writes;
}

async function healMergeMarkers(args: {
  readonly tx: SqlClient;
  readonly input: LocalMergeInput;
  readonly nowIso: string;
  readonly changed: Set<string>;
  readonly hasMarkers: boolean;
}): Promise<void> {
  if (!args.hasMarkers || args.input.askedFrom !== undefined) return;
  for (const table of await healOptimisticPeerOrphans(
    args.tx,
    args.input.tables,
    args.nowIso,
    { hasMarkers: true }
  )) {
    args.changed.add(table);
  }
}

export async function applyFullMergeTx(args: {
  readonly prepared: PreparedTables | undefined;
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly input: LocalMergeInput;
  readonly nonEmptyTables: readonly string[];
  readonly changed: Set<string>;
}): Promise<boolean> {
  const { tx, deps, input, nonEmptyTables, changed } = args;
  bindTxToDb(tx, deps.db);
  if (input.isCurrent?.() === false) return false;
  const applyingChunk = input.mergePhase === 'apply';
  const [held, shapes, hasMarkers, pending] = await Promise.all([
    readHeldOf(tx, input.scopeHash, input.queryName),
    prefetchTableShapes(tx, nonEmptyTables),
    applyingChunk ? false : hasActivePeerMarkers(tx),
    applyingChunk ? [] : readPendingMutations(tx, deps.clientId),
  ]);
  if (isOutdated(input, held)) return false;
  if (input.isCurrent?.() === false) return false;
  if (applyingChunk) {
    await applyMergeChunkWrites({
      prepared: args.prepared,
      tx,
      deps,
      input,
      changed,
      shapes,
    });
    return true;
  }
  const checkpoint = movedPast(input.checkpoint, held.checkpoint);
  setPreloadedPending(tx, pending);
  const nowIso = deps.env.now().toISOString();
  const writes =
    input.mergePhase === 'finish'
      ? startFullMergeFinish({
          tx,
          deps,
          input,
          checkpoint,
          nowIso,
          changed,
        })
      : startFullMergeWrites({
          prepared: args.prepared,
          tx,
          deps,
          input,
          checkpoint,
          nowIso,
          changed,
          shapes,
        });
  if (!hasMarkers && pending.length === 0) schedulePipelinedCommit(tx);
  await writes;
  await healMergeMarkers({ tx, input, nowIso, changed, hasMarkers });
  return true;
}

const BULK_ROWS = 512;
type Planner = ActorRef<MergeBatch, MergeGroup[]>;
const planners = new WeakMap<SqlClient, Planner>();
const workerTransactionDbs = new WeakSet<object>();

export function markWorkerTransactionDb(db: object): void {
  workerTransactionDbs.add(db);
}

export function stopMergePreparation(db: SqlClient) {
  planners.get(db)?.stop();
  planners.delete(db);
}

function matchesPlan(
  groups: readonly MergeGroup[],
  columns: readonly string[],
  expected: number
): boolean {
  let count = 0;
  for (const { cols, leftOut, chunks } of groups) {
    if (!cols.includes('id') || !cols.every((name) => columns.includes(name)))
      return false;
    if (!leftOut.every((name) => cols.includes(name))) return false;
    for (const chunk of chunks) {
      if (
        !chunk.length ||
        chunk.length > MAX_SQLITE_VARS ||
        chunk.length % cols.length !== 0
      )
        return false;
      count += chunk.length / cols.length;
    }
  }
  return count === expected;
}

export async function prepareBulkMerge(
  db: SqlClient,
  tables: EntityTables,
  now: () => Date
): Promise<PreparedTables | undefined> {
  if (workerTransactionDbs.has(db)) return undefined;
  const large = Object.keys(tables).filter(
    (name) => (tables[name]?.length ?? 0) >= BULK_ROWS
  );
  if (!large.length) return;
  try {
    const planner = planners.get(db) ?? openRemoteActor(mergePlan);
    if (!planner) return;
    planners.set(db, planner);
    const shapes = await prefetchTableShapes(db, large);
    const prepared = new Map<
      string,
      { readonly columns: readonly string[]; readonly groups: MergeGroup[] }
    >();
    for (const table of large) {
      const localCols = shapes.get(table)?.columns;
      const rows = tables[table];
      if (!localCols?.length || !rows) continue;
      const groups = await planner.ask({
        table,
        rows,
        localCols,
        nowIso: now().toISOString(),
        skipInvalidIds: false,
      });
      if (!matchesPlan(groups, localCols, rows.length))
        throw new Error('Invalid merge plan');
      prepared.set(table, { columns: localCols, groups });
    }
    return prepared;
  } catch {
    stopMergePreparation(db);
    return undefined;
  }
}
