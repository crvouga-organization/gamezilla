import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { type Accessor, createSignal, untrack } from 'solid-js';
import type { OptimisticMatchmaking } from './optimistic-matchmaking';
import { searchActivationLog } from './pending-search-activation';
import type { MultiplayerData } from './use-multiplayer-data';
import { useSearchDevice } from './use-search-admission';

export type SearchSettlement = {
  readonly stopping: boolean;
  readonly retry?: () => void;
} | null;

const checking = { stopping: false };
const stopping = { stopping: true };

export function useSearchSettlement(
  data: MultiplayerData,
  optimistic: OptimisticMatchmaking
): Accessor<SearchSettlement> {
  const device = useSearchDevice();
  const sync = useSyncEngine();
  const [attempt, setAttempt] = createSignal(0);
  const [state, setState] = createSignal<SearchSettlement>(checking);
  const retry = () => setAttempt((n) => n + 1);
  createSteadyEffect(
    () =>
      device.connected() && device.actor() && device.device()
        ? [device.actor(), device.device(), attempt()]
        : null,
    (scope) => {
      if (!scope) {
        setState(null);
        return;
      }
      let current = true;
      const journal = untrack(() => searchActivationLog(device));
      const active = () => current && journal.current() && device.connected();
      const check = async () => {
        const previous = await journal.previous();
        if (!active()) return;
        if (previous) {
          setState(stopping);
          await journal.recover();
          if (!active()) return;
          const row = data.rawSearch();
          if (row?.search_id === previous && row.standing === 'waiting')
            await sync.refreshQueries();
        }
        if (active()) setState(null);
      };
      setState(checking);
      void check().catch(() => {
        if (active()) setState({ stopping: false, retry });
      });
      return () => {
        current = false;
      };
    }
  );
  return () => {
    if (data.game()?.outcome === 'ongoing') return null;
    const local = optimistic.search();
    if (local?.kind === 'stopping' && local.reconciling) return stopping;
    return state();
  };
}
