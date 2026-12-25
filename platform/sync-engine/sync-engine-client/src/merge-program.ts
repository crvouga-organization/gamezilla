import { assert } from '@platform/assert-shared/singleton';
import { transactionPrograms } from '@platform/sql-client-shared/transaction-program';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type { MergeApplierDeps, MergeFullInput } from './merge';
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
  | { readonly kind: 'wipe'; readonly replay: 'all' | 'marked' };
export type MergeProgramInput = {
  readonly work: Work;
  readonly clientId: string;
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

export async function tryMergeProgram(
  deps: MergeApplierDeps,
  work: Work,
  fence?: MergeFullInput
): Promise<'applied' | 'stale' | undefined> {
  const registration = registered.get(deps.env);
  if (!registration) return;
  const { actorId, deviceId, accountId, isAnon } = deps.env;
  const commitEmpty = peerEmptyProbe(deps.db);
  try {
    const result = await deps.db.transaction(async (tx) => {
      const run = transactionPrograms.get(tx);
      if (!run) throw new ProgramRollback(undefined);
      if (fence?.isCurrent?.() === false) throw new ProgramRollback('stale');
      const input: MergeProgramInput = {
        work,
        clientId: deps.clientId,
        identity: { actorId, deviceId, accountId, isAnon },
        nowIso: deps.env.now().toISOString(),
        gamesLoaded: registration.gamesLoaded,
      };
      const reply = await run({ module: registration.module, input });
      if (reply === null) throw new ProgramRollback(undefined);
      const { outcome, changed, rebased, peerEmpty } = reply;
      if (outcome === 'stale' || fence?.isCurrent?.() === false)
        throw new ProgramRollback('stale');
      if (
        outcome !== 'applied' ||
        !Array.isArray(changed) ||
        !changed.every((table): table is string => typeof table === 'string') ||
        typeof rebased !== 'boolean' ||
        typeof peerEmpty !== 'boolean'
      )
        throw new Error('Invalid merge program response');
      return { changed, rebased, peerEmpty };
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
