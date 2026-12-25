import type { SqlClient } from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import type { ResultSnapshotWire } from '@platform/sync-engine-shared/v2';
import {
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
