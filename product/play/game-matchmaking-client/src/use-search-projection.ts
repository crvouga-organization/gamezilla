import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import type { OptimisticMatchmaking } from './optimistic-matchmaking';
import type { MultiplayerData } from './use-multiplayer-data';

const PUSH_GRACE_MS = 1000;
const waitingOnReturn = new WeakSet<SyncEngine>();

function useSearchOnline() {
  const lifecycle = useAppLifecycle();
  const sync = useSyncEngine();
  const awake = () => lifecycle.isForeground() && lifecycle.isOnline();
  const [available, setAvailable] = createSignal(awake());
  onCleanup(lifecycle.subscribe(() => setAvailable(awake())));
  return createMemo(() => available() && sync.status().online);
}

function useAcceptedSearch(optimistic: OptimisticMatchmaking | undefined) {
  const timers = useTimers();
  const accepted = createMemo(() => {
    const local = optimistic?.search();
    const active = optimistic?.searchSession.active;
    return local?.kind === 'searching' &&
      !local.reconciling &&
      active &&
      !active.unconfirmed &&
      local.expectedSearchId === active.expectedSearchId
      ? local.token
      : null;
  });
  createSteadyEffect(accepted, (token) => {
    if (token === null) return;
    const expiry = timers.setTimeout(
      () => optimistic?.settleSearch(token),
      SEARCH_LEASE_MS
    );
    return () => timers.clearTimeout(expiry);
  });
  return accepted;
}

function useSearchReturn(
  available: Accessor<boolean>,
  waiting: Accessor<boolean>,
  refresh: () => void
) {
  const engine = useSyncEngineInstance();
  createSteadyEffect(
    () => (available() ? waiting() : null),
    (pending, previous) => {
      if (pending === null) return;
      if (previous == null && (pending || waitingOnReturn.has(engine)))
        refresh();
      if (pending) waitingOnReturn.add(engine);
      else waitingOnReturn.delete(engine);
    }
  );
}

type Renewal = {
  readonly searchId: string;
  readonly previousLease: number | null | undefined;
};

export function useSearchProjection(
  data: Pick<MultiplayerData, 'rawSearch' | 'seeksForSpace'>,
  optimistic: OptimisticMatchmaking | undefined
) {
  const timers = useTimers();
  const sync = useSyncEngine();
  const online = useSearchOnline();
  const available = () => online() && data.seeksForSpace();
  const accepted = useAcceptedSearch(optimistic);
  const [lastRenewal, setRenewed] = createSignal<Renewal>();
  const refreshSession = () => {
    sync
      .subscribeQuery('chessMultiplayerSession', {}, { asksAgain: true })
      .unsubscribe();
  };
  useSearchReturn(
    available,
    () => accepted() !== null || data.rawSearch()?.standing === 'waiting',
    refreshSession
  );
  createSteadyEffect(
    () => {
      if (!available()) return null;
      const token = accepted();
      if (token !== null) return token;
      const last = lastRenewal();
      const row = data.rawSearch();
      return last &&
        (row?.standing === 'waiting' || row?.standing === 'ended') &&
        row.search_id === last.searchId &&
        row.lease_until_ms === last.previousLease
        ? last
        : null;
    },
    (missing) => {
      if (missing === null) return;
      const check = timers.setTimeout(() => {
        if (typeof missing !== 'number') setRenewed(undefined);
        refreshSession();
      }, PUSH_GRACE_MS);
      const retryMissingStart =
        typeof missing === 'number'
          ? timers.setTimeout(refreshSession, SEARCH_LEASE_MS / 3)
          : undefined;
      return () => {
        timers.clearTimeout(check);
        if (retryMissingStart !== undefined)
          timers.clearTimeout(retryMissingStart);
      };
    },
    { equals: Object.is }
  );
  return { online, renewed: setRenewed };
}
