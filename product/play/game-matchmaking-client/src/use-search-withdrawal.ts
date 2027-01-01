import { useTimers } from '@platform/clock-client/solid';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type {
  MutateResult,
  MutationArgs,
} from '@platform/sync-engine-shared/mutations-types';
import { withdrawPreparedOpponentSearchMutation as withdraw } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';

export function useSearchWithdrawal() {
  const { postWithdrawal } = useSyncEngineInstance();
  const timers = useTimers();
  return async (
    stop: MutationArgs<typeof withdraw>,
    released: Promise<void>,
    timeoutMs: number
  ): Promise<MutateResult> => {
    if (!postWithdrawal) throw new Error('No cancellation transport.');
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timeout = timers.setTimeout(abort, timeoutMs);
    void released.then(abort);
    try {
      const verdict = await postWithdrawal(
        { id: stop.requestId, name: withdraw.name, args: JSON.stringify(stop) },
        controller.signal
      );
      return verdict.status === 'applied'
        ? { ok: true, mutationId: verdict.mutationId }
        : {
            ok: false,
            failures: [
              {
                rule: withdraw.name,
                code: verdict.code,
                message: verdict.message,
              },
            ],
          };
    } finally {
      timers.clearTimeout(timeout);
    }
  };
}
