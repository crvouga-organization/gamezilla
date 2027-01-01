import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js';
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

function useForegroundAndOnline() {
  const lifecycle = useAppLifecycle();
  const awake = () => lifecycle.isForeground() && lifecycle.isOnline();
  const [available, setAvailable] = createSignal(awake());
  onCleanup(lifecycle.subscribe(() => setAvailable(awake())));
  return available;
}

function unconfirmedStop(optimistic: OptimisticMatchmaking) {
  const local = optimistic.search();
  return local?.kind === 'stopping' && local.unconfirmedFind
    ? {
        id: local.stoppedSearchId,
        find: local.unconfirmedFind,
        token: local.token,
      }
    : null;
}

async function settleWithdrawal(
  journal: ReturnType<typeof searchActivationLog>,
  previous: string,
  failed: ReturnType<typeof unconfirmedStop>
) {
  if (!failed) return journal.recover();
  if (
    failed.id !== previous ||
    opponentSearchId(journal.actor, failed.find) !== previous
  )
    return;
  await journal.cancel(failed.find);
}

function retryFailedStop(
  optimistic: OptimisticMatchmaking,
  retry: () => void
): SearchSettlement {
  const failed = unconfirmedStop(optimistic);
  if (!failed) return null;
  return {
    stopping: false,
    retry: () => {
      if (optimistic.search()?.token === failed.token) retry();
    },
  };
}

export function useSearchSettlement(
  data: MultiplayerData,
  optimistic: OptimisticMatchmaking
): Accessor<SearchSettlement> {
  const device = useSearchDevice();
  const sync = useSyncEngine();
  const available = useForegroundAndOnline();
  const [attempt, setAttempt] = createSignal(0);
  const [state, setState] = createSignal<SearchSettlement>(checking);
  const retry = () => setAttempt((n) => n + 1);
  const refreshWaiting = async (id: string) => {
    const row = data.rawSearch();
    if (row?.search_id === id && row.standing === 'waiting')
      await sync.refreshQueries();
  };
  createSteadyEffect(
    () =>
      available() && device.connected() && device.actor() && device.device()
        ? [device.actor(), device.device(), attempt()]
        : null,
    (scope) => {
      if (!scope) {
        setState(null);
        return;
      }
      let current = true;
      const journal = untrack(() => searchActivationLog(device));
      const failed = untrack(() => unconfirmedStop(optimistic));
      const active = () => current && journal.current() && device.connected();
      const check = async () => {
        const previous = await journal.previous();
        if (!active()) return;
        if (previous) {
          setState(stopping);
          await settleWithdrawal(journal, previous, failed);
          if (!active()) return;
          await refreshWaiting(previous);
        }
        if (!active()) return;
        if (failed) optimistic.clearSearch(failed.token);
        setState(null);
      };
      setState(checking);
      void check().catch(() => {
        if (active()) setState(failed ? null : { stopping: false, retry });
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
    return state() ?? retryFailedStop(optimistic, retry);
  };
}
