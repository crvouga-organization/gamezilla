import type { ProgramResult } from '@platform/sql-client-shared/interface';
import {
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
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
import type { MergeApplierDeps, MergeFullInput } from './merge-upsert';
import { peerEmptyProbe } from './optimistic-peer-rows';
import type { ResultMergeInput } from './result-merge';

export type AnswerMerge =
  | { readonly kind: 'full'; readonly input: MergeFullInput }
  | { readonly kind: 'result'; readonly input: ResultMergeInput };

export type AnswerMergeResult = {
  readonly outcome: 'applied' | 'stale';
  readonly changed: readonly string[];
};

export function answerIsCurrent({ input }: AnswerMerge): boolean {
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

export function assertAnswersCurrent(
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

export async function tryMergeProgramBatch(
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
