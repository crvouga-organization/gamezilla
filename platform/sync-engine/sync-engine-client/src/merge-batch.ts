import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import {
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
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
  checkedResult,
  type MergeProgramRegistration,
  mergeProgramFor,
  prepareBaseProgram,
  preparePackedTablesOutsideTx,
  prepareReplayOutsideTx,
  programInputFor,
  type RequestedWork,
} from './merge-preparation';
import {
  bindTxToDb,
  type MergeApplierDeps,
  type MergeFullInput,
} from './merge-upsert';
import { peerEmptyProbe } from './optimistic-peer-rows';
import { prepareRebaseDeps } from './replay-savepoint';
import {
  MERGE_WRITE_CHUNK_ROWS,
  markWorkerTransactionDb,
  type ResultMergeInput,
} from './result-merge';

export type AnswerMerge =
  | { readonly kind: 'full'; readonly input: MergeFullInput }
  | { readonly kind: 'result'; readonly input: ResultMergeInput };

type AnswerMergeResult = {
  readonly outcome: 'applied' | 'stale';
  readonly changed: readonly string[];
};

function answerIsCurrent({ input }: AnswerMerge): boolean {
  return input.isCurrent?.() !== false;
}

type AnswerReply = AnswerMergeResult & {
  readonly rebased: boolean;
  readonly peerEmpty: boolean | undefined;
};

const STALE_ANSWER: AnswerReply = {
  outcome: 'stale',
  changed: [],
  rebased: false,
  peerEmpty: undefined,
};

function requestedWorkOf(merge: AnswerMerge): RequestedWork {
  if (merge.kind === 'result') return merge;
  const {
    isCurrent: _current,
    onRebasedPending: _pending,
    ...input
  } = merge.input;
  return { kind: 'full', input };
}

function answerReply(reply: ProgramResult, work: RequestedWork): AnswerReply {
  if (reply['outcome'] === 'stale') return STALE_ANSWER;
  const { changed, rebased, peerEmpty } = checkedResult(reply, work);
  return {
    outcome: 'applied',
    changed,
    rebased,
    peerEmpty: work.kind === 'full' ? peerEmpty : undefined,
  };
}

function assertAnswersCurrent(
  merges: readonly AnswerMerge[],
  results: readonly AnswerMergeResult[]
): void {
  const replaced = merges.some(
    (merge, index) =>
      results[index]?.outcome === 'applied' && !answerIsCurrent(merge)
  );
  if (replaced)
    throw new Error('An answer was replaced before its batch was saved');
}

async function runAnswerPrograms(args: {
  readonly deps: MergeApplierDeps;
  readonly registration: MergeProgramRegistration;
  readonly merges: readonly AnswerMerge[];
  readonly prepareIds: readonly (string | undefined)[];
}): Promise<readonly AnswerReply[] | undefined> {
  const { deps, registration, merges, prepareIds } = args;
  return deps.db.transaction(async (tx) => {
    const run = transactionPrograms.get(tx);
    if (!run) return undefined;
    const replies: AnswerReply[] = [];
    for (const [index, merge] of merges.entries()) {
      if (!answerIsCurrent(merge)) {
        replies.push(STALE_ANSWER);
        continue;
      }
      const work = requestedWorkOf(merge);
      const input = programInputFor({
        deps,
        gamesLoaded: registration.gamesLoaded,
        work,
        prepareId: prepareIds[index],
      });
      const reply = await run({ module: registration.module, input });
      if (reply === null) throw new Error('Merge program unavailable');
      replies.push(answerReply(reply, work));
    }
    assertAnswersCurrent(merges, replies);
    return replies;
  });
}

async function prepareAnswers(
  deps: MergeApplierDeps,
  registration: MergeProgramRegistration,
  merges: readonly AnswerMerge[]
): Promise<readonly (string | undefined)[]> {
  if (!transactionProgramPreparers.has(deps.db)) return [];
  await prepareBaseProgram(deps.db, registration);
  const [prepareIds] = await Promise.all([
    Promise.all(
      merges.map((merge) =>
        preparePackedTablesOutsideTx(deps, registration, merge)
      )
    ),
    merges.some(({ kind }) => kind === 'full')
      ? prepareReplayOutsideTx(deps, registration, 'full')
      : undefined,
  ]);
  return prepareIds;
}

async function tryMergeProgramBatch(
  deps: MergeApplierDeps,
  merges: readonly AnswerMerge[]
): Promise<readonly AnswerMergeResult[] | undefined> {
  const registration = mergeProgramFor(deps.env);
  if (!registration) return;
  const prepareIds = await prepareAnswers(deps, registration, merges);
  const commitEmpty = peerEmptyProbe(deps.db);
  const replies = await runAnswerPrograms({
    deps,
    registration,
    merges,
    prepareIds,
  });
  if (replies === undefined) return;
  const lastProbe = replies.findLast(
    ({ peerEmpty }) => peerEmpty !== undefined
  );
  if (lastProbe?.peerEmpty === true) commitEmpty();
  for (const [index, { rebased }] of replies.entries()) {
    const merge = merges[index];
    if (rebased && merge?.kind === 'full') merge.input.onRebasedPending?.();
  }
  return replies;
}

const MERGE_BATCH_ANSWERS = 16;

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

export function transactionView(tx: SqlClient): SqlClient {
  const runBatch = tx.runBatch;
  const view: SqlClient = {
    connect: async () => {},
    disconnect: async () => {},
    prepare: (q) => tx.prepare(q),
    run: (q) => tx.run(q),
    query: (q) => tx.query(q),
    ...(runBatch === undefined
      ? {}
      : { runBatch: (statements) => runBatch.call(tx, statements) }),
    transaction: async (fn) => fn(view),
  };
  bindTxToDb(view, tx);
  markWorkerTransactionDb(view);
  return view;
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
    const batchCommit = Symbol();
    for (const [index, { outcome, changed }] of results.entries()) {
      if (changed.length > 0) deps.bus.emit(changed, batchCommit);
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
  const refused: unknown[] = [];
  for (const { work, settle } of merges) {
    try {
      settle(await applyOne(deps, work));
    } catch (error) {
      refused.push(error);
    }
  }
  if (refused.length > 0) throw refused[0];
}
