import type { MutationBatchResponse } from '@platform/sync-engine-shared/v2';
import type { StoredMutation } from './stored-mutation-rows';

export type RefusalHandling = {
  readonly onError: (error: unknown) => void;
  readonly onRejected?: (() => Promise<void>) | undefined;
  readonly retainsLocalRows?:
    | ((mutationName: string) => boolean | Promise<boolean>)
    | undefined;
};

export async function resolveClearOptimisticIds(
  options: RefusalHandling,
  pending: readonly StoredMutation[],
  result: MutationBatchResponse
): Promise<readonly string[]> {
  const clearIds: string[] = [];
  for (const verdict of result.verdicts) {
    if (verdict.status !== 'rejected') {
      clearIds.push(verdict.mutationId);
      continue;
    }
    const origin = pending.find((row) => row.id === verdict.mutationId);
    if (
      origin !== undefined &&
      (await options.retainsLocalRows?.(origin.name)) === true
    ) {
      clearIds.push(verdict.mutationId);
    }
  }
  return clearIds;
}

export function scheduleRejectedHook(
  options: RefusalHandling,
  result: MutationBatchResponse
): void {
  if (!result.verdicts.some((verdict) => verdict.status === 'rejected')) return;
  void Promise.resolve()
    .then(() => options.onRejected?.())
    .catch(options.onError);
}
