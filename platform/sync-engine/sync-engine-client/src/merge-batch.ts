import { assert } from '@platform/assert-shared/singleton';
import {
  isPackedTables,
  type MergeTables,
  tableCounts,
} from '@platform/sync-engine-wire-client/query-wire-response';
import {
  applyFullMerge,
  applyResultSnapshot,
  withMergeSingleFlight,
} from './merge';
import {
  type AnswerMerge,
  type AnswerMergeResult,
  answerIsCurrent,
  assertAnswersCurrent,
  tryMergeProgramBatch,
} from './merge-program-batch';
import { bindTxToDb, type MergeApplierDeps } from './merge-upsert';
import { prepareRebaseDeps } from './replay-savepoint';
import { MERGE_WRITE_CHUNK_ROWS } from './result-merge';
import { createTableChangeBus } from './table-change-bus';
import { transactionView } from './transaction-view';

export const MERGE_BATCH_ANSWERS = 16;

export type SettledMerge = {
  readonly work: AnswerMerge;
  readonly settle: (outcome: 'applied' | 'stale') => void;
};

function rowsOf(tables: MergeTables): number {
  return isPackedTables(tables)
    ? tables.rowCount
    : tableCounts(tables).rowCount;
}

function rowsOfMerge({ work }: SettledMerge): number {
  return work.kind === 'full' ? rowsOf(work.input.tables) : 0;
}

export function fitsMergeBatch(
  batch: readonly SettledMerge[],
  next: SettledMerge
): boolean {
  if (batch.length === 0) return true;
  if (batch.length >= MERGE_BATCH_ANSWERS) return false;
  const held = batch.reduce((rows, merge) => rows + rowsOfMerge(merge), 0);
  return held + rowsOfMerge(next) <= MERGE_WRITE_CHUNK_ROWS;
}

function applyOne(
  deps: MergeApplierDeps,
  work: AnswerMerge
): Promise<'applied' | 'stale'> {
  return work.kind === 'full'
    ? applyFullMerge(deps, work.input)
    : applyResultSnapshot(deps, work.input);
}

async function applyInOneTransaction(
  deps: MergeApplierDeps,
  works: readonly AnswerMerge[]
): Promise<readonly AnswerMergeResult[]> {
  await prepareRebaseDeps(deps);
  return deps.db.transaction(async (tx) => {
    bindTxToDb(tx, deps.db);
    const db = transactionView(tx);
    const results: AnswerMergeResult[] = [];
    for (const work of works) {
      const changed = new Set<string>();
      const bus = createTableChangeBus();
      bus.subscribe((tables) => {
        for (const table of tables) changed.add(table);
      });
      const outcome = answerIsCurrent(work)
        ? await applyOne({ ...deps, db, bus }, work)
        : 'stale';
      results.push({ outcome, changed: [...changed] });
    }
    assertAnswersCurrent(works, results);
    return results;
  });
}

async function applyTogether(
  deps: MergeApplierDeps,
  merges: readonly SettledMerge[]
): Promise<boolean> {
  const works = merges.map(({ work }) => work);
  return withMergeSingleFlight(deps.db, async () => {
    let results: readonly AnswerMergeResult[];
    try {
      results =
        (await tryMergeProgramBatch(deps, works)) ??
        (await applyInOneTransaction(deps, works));
    } catch {
      return false;
    }
    assert.equals(
      results.length,
      merges.length,
      'a merge batch must decide every answer'
    );
    for (const [index, { outcome, changed }] of results.entries()) {
      if (changed.length > 0) deps.bus.emit(changed);
      merges[index]?.settle(outcome);
    }
    return true;
  });
}

export async function applyMergeBatch(
  deps: MergeApplierDeps,
  merges: readonly SettledMerge[]
): Promise<void> {
  assert.ok(
    merges.length <= MERGE_BATCH_ANSWERS,
    'a merge batch must stay bounded'
  );
  if (merges.length > 1 && (await applyTogether(deps, merges))) return;
  for (const { work, settle } of merges) settle(await applyOne(deps, work));
}
