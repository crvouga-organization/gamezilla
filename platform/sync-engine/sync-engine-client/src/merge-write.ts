import type { SqlClient } from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import {
  entitySnapshotWrite,
  upsertSnapshot,
} from '@platform/sync-engine-snapshots-client/query-snapshots';
import type { PreparedTables } from './merge-bulk-prepare';
import type { LocalMergeInput, MergeApplierDeps } from './merge-types';
import {
  bindTxToDb,
  prefetchTableColumns,
  startMergeTables,
} from './merge-upsert';
import {
  hasActivePeerMarkers,
  healOptimisticPeerOrphans,
} from './optimistic-peer-rows';
import { readPendingMutations, setPreloadedPending } from './replay-savepoint';
import {
  isOutdated,
  movedPast,
  readHeldOf,
  touchScopeMeta,
} from './scope-progress';

export function startFullMergeWrites(args: {
  readonly prepared: PreparedTables | undefined;
  readonly tx: SqlClient;
  readonly deps: MergeApplierDeps;
  readonly input: LocalMergeInput;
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

export function startFullMergeFinish(args: {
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
  readonly tableCols: ReadonlyMap<string, readonly string[]>;
}): Promise<void> {
  const writes = Promise.all(
    startMergeTables({
      tx: args.tx,
      env: args.deps.env,
      tables: args.input.tables,
      prepared: args.prepared,
      changed: args.changed,
      tableCols: args.tableCols,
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
  if (!args.hasMarkers) return;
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
  if (input.mergePhase === 'apply') {
    await applyMergeChunkWrites({
      prepared: args.prepared,
      tx,
      deps,
      input,
      changed,
      tableCols,
    });
    return true;
  }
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
          tableCols,
        });
  if (!hasMarkers && pending.length === 0) schedulePipelinedCommit(tx);
  await writes;
  await healMergeMarkers({ tx, input, nowIso, changed, hasMarkers });
  return true;
}
