import { useTimers } from '@platform/clock-client/solid';
import { useOptionalOriginAvailability } from '@platform/http-context-client/solid';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import {
  CONNECTION_CHECK_BUDGET_MS,
  onlineAfterRefresh,
} from '@product/spaces-shared/answer-connection';

export function useCheckConnection(): () => Promise<boolean> {
  const engine = useSyncEngineInstance();
  const timers = useTimers();
  const origin = useOptionalOriginAvailability();
  return () =>
    onlineAfterRefresh({
      originAnswered: (giveUp) =>
        origin?.waitUntilAvailable(giveUp) ?? Promise.resolve(),
      refresh: () => engine.refreshQueries(),
      online: () => engine.status.getSnapshot().online,
      budgetMs: CONNECTION_CHECK_BUDGET_MS,
      schedule: (ms, run) => {
        const handle = timers.setTimeout(run, ms);
        return () => {
          timers.clearTimeout(handle);
        };
      },
    });
}
