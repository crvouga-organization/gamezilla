import { assert } from '@platform/assert-shared/singleton';
import {
  type ProgramResult,
  transactionPrograms,
} from '@platform/sql-client-shared/transaction-program';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type {
  denyScope,
  MergeApplierDeps,
  MergeFullInput,
  ResultMergeInput,
} from './merge';
import { peerEmptyProbe } from './optimistic-peer-rows';
import type { RowPush } from './scope-progress';

type Work =
  | {
      readonly kind: 'full';
      readonly input: Omit<MergeFullInput, 'onRebasedPending' | 'isCurrent'>;
    }
  | {
      readonly kind: 'images';
      readonly tables: MergeFullInput['tables'];
      readonly push: RowPush | undefined;
    }
  | { readonly kind: 'deny'; readonly args: Parameters<typeof denyScope>[1] }
  | { readonly kind: 'wipe'; readonly replay: 'all' | 'marked' };
export type MergeProgramInput = {
  readonly work:
    | Work
    | {
        readonly kind: 'result';
        readonly input: Omit<ResultMergeInput, 'isCurrent' | 'pinned'>;
        readonly pinned: readonly string[];
      };
  readonly clientId: string | undefined;
  readonly identity: Pick<
    MutationEnv,
    'actorId' | 'deviceId' | 'accountId' | 'isAnon'
  >;
  readonly nowIso: string;
  readonly gamesLoaded: boolean;
};

const registered = new WeakMap<
  MutationEnv,
  { module: string; gamesLoaded: boolean }
>();
export function registerMergeProgram(
  env: MutationEnv,
  module: string,
  gamesLoaded: boolean
): void {
  assert.nonEmptyString(module, 'Merge program module required');
  registered.set(env, { module, gamesLoaded });
}

class ProgramRollback extends Error {
  constructor(readonly outcome: 'stale' | undefined) {
    super(outcome ?? 'Merge program unavailable');
  }
}

type RequestedWork =
  | Work
  | { readonly kind: 'result'; readonly input: ResultMergeInput };

function serializeWork(work: RequestedWork): MergeProgramInput['work'] {
  if (work.kind !== 'result') return work;
  const { pinned, isCurrent: _current, ...input } = work.input;
  return { kind: 'result', input, pinned: [...pinned()] };
}

function checkEvictions(evicted: unknown, input: ResultMergeInput): void {
  if (
    !Array.isArray(evicted) ||
    !evicted.every((scope): scope is string => typeof scope === 'string')
  )
    throw new Error('Invalid result eviction list');
  // Only the tab knows about scopes opened while the worker was writing.
  if (!evicted.length) return;
  const current = input.pinned();
  if (evicted.some((scope) => current.has(scope)))
    throw new ProgramRollback('stale');
}

function checkedResult(reply: ProgramResult, work: RequestedWork) {
  const { outcome, changed, rebased, peerEmpty } = reply;
  if (outcome === 'stale') throw new ProgramRollback('stale');
  if (
    outcome !== 'applied' ||
    !Array.isArray(changed) ||
    !changed.every((table): table is string => typeof table === 'string') ||
    typeof rebased !== 'boolean' ||
    typeof peerEmpty !== 'boolean'
  )
    throw new Error('Invalid merge program response');
  if (work.kind === 'result') checkEvictions(reply['evicted'], work.input);
  return { changed, rebased, peerEmpty };
}

export async function tryMergeProgram(
  deps: Pick<MergeApplierDeps, 'env' | 'bus' | 'db'> &
    Partial<Pick<MergeApplierDeps, 'clientId'>>,
  work: RequestedWork,
  fence?: MergeFullInput
): Promise<'applied' | 'stale' | undefined> {
  const registration = registered.get(deps.env);
  if (!registration) return;
  const { actorId, deviceId, accountId, isAnon } = deps.env;
  const isCurrent =
    work.kind === 'result' ? work.input.isCurrent : fence?.isCurrent;
  const commitEmpty = peerEmptyProbe(deps.db);
  try {
    const result = await deps.db.transaction(async (tx) => {
      const run = transactionPrograms.get(tx);
      if (!run) throw new ProgramRollback(undefined);
      if (isCurrent?.() === false) throw new ProgramRollback('stale');
      const input: MergeProgramInput = {
        work: serializeWork(work),
        clientId: deps.clientId,
        identity: { actorId, deviceId, accountId, isAnon },
        nowIso: deps.env.now().toISOString(),
        gamesLoaded: registration.gamesLoaded,
      };
      const reply = await run({ module: registration.module, input });
      if (reply === null) throw new ProgramRollback(undefined);
      if (isCurrent?.() === false) throw new ProgramRollback('stale');
      return checkedResult(reply, work);
    });
    if (result.peerEmpty) commitEmpty();
    if (result.rebased) fence?.onRebasedPending?.();
    if (result.changed.length) deps.bus.emit(result.changed);
    return 'applied';
  } catch (error) {
    if (error instanceof ProgramRollback) return error.outcome;
    throw error;
  }
}
