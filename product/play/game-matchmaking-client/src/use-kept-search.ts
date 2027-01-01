import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  renewOpponentSearchMutation,
  SEARCH_LEASE_MS,
} from '@product/game-matchmaking-shared/search-projection';
import { type Accessor, createMemo, onCleanup, untrack } from 'solid-js';

import type { OptimisticMatchmaking } from './optimistic-matchmaking';
import { searchActivationLog } from './pending-search-activation';
import { useMultiplayerControlCapture } from './use-match-room';
import type { MultiplayerData } from './use-multiplayer-data';
import { useSearchDevice } from './use-search-admission';
import { useSearchProjection } from './use-search-projection';

export const SEARCH_RENEWAL_MS = SEARCH_LEASE_MS / 3;
const SEARCH_MAX_BACKOFF_MS = 120_000;
const MAX_SEARCH_FAILURES = 6;
const MAX_SEARCH_TURNS = 1_000_000;

export function useConnectedSearch() {
  const lifecycle = useAppLifecycle();
  let pending: AbortController | undefined;
  onCleanup(() => pending?.abort());
  return async (send: (request: AbortController) => Promise<void>) => {
    if (!lifecycle.isOnline() || !lifecycle.isForeground()) return;
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const stop = lifecycle.subscribe((event) => {
      if (event === 'offline' || event === 'background') request.abort();
    });
    try {
      await send(request);
    } finally {
      stop();
      if (pending === request) pending = undefined;
    }
  };
}

export type KeptSearch = {
  readonly spaceId?: string | undefined;
  readonly searchId: string;
};

function startRenewalLoop(
  timers: ReturnType<typeof useTimers>,
  keep: () => Promise<boolean>,
  renewNow: boolean
): () => void {
  let active = true;
  let timer: unknown | null = null;
  const waitTurn = (delayMs: number) =>
    new Promise<boolean>((resolve) => {
      if (!active) return resolve(false);
      timer = timers.setTimeout(() => {
        timer = null;
        resolve(active);
      }, delayMs);
    });
  const run = async () => {
    let failures = 0;
    let delayMs = renewNow ? 0 : SEARCH_RENEWAL_MS;
    for (let turn = 0; turn < MAX_SEARCH_TURNS; turn += 1) {
      if (delayMs > 0 && !(await waitTurn(delayMs))) return;
      if (!active) return;
      if (await keep()) {
        failures = 0;
        delayMs = SEARCH_RENEWAL_MS;
      } else {
        failures += 1;
        if (failures >= MAX_SEARCH_FAILURES) return;
        delayMs = Math.min(
          SEARCH_MAX_BACKOFF_MS,
          SEARCH_RENEWAL_MS * 2 ** (failures - 1)
        );
      }
    }
  };
  void run();
  return () => {
    active = false;
    if (timer !== null) timers.clearTimeout(timer);
  };
}

export function useKeptSearch<A>(args: {
  readonly search: Accessor<KeptSearch | null>;
  readonly leftMs: () => number;
  readonly prepare: (search: KeptSearch) => Promise<A>;
  readonly renew: (prepared: A) => Promise<unknown>;
}): void {
  const timers = useTimers();
  createSteadyEffect(args.search, (search) => {
    if (search === null) return;
    let active = true;
    const keep = async (): Promise<boolean> => {
      try {
        const prepared = await untrack(() => args.prepare(search));
        if (active) await args.renew(prepared);
        return true;
      } catch {
        return false;
      }
    };
    const renewNow = untrack(
      () => args.leftMs() <= SEARCH_LEASE_MS - SEARCH_RENEWAL_MS
    );
    const stop = startRenewalLoop(timers, keep, renewNow);
    return () => {
      active = false;
      stop();
    };
  });
}

export function useSearchLease(
  data: MultiplayerData,
  optimistic?: OptimisticMatchmaking
) {
  const clock = useClock();
  const client = useMutationClient();
  const session = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const capture = useMultiplayerControlCapture(data);
  const device = useSearchDevice();
  const projection = useSearchProjection(data, optimistic);
  const renewable = createMemo(() => {
    const row = data.rawSearch();
    const local = optimistic?.search();
    if (row?.standing !== 'waiting') return null;
    return local?.kind === 'stopping' && local.stoppedSearchId === row.search_id
      ? null
      : row;
  });
  useKeptSearch({
    search: () => {
      const row = renewable();
      if (
        !row ||
        !data.seeksForSpace() ||
        !projection.online() ||
        session?.readOnly ||
        session?.checking
      )
        return null;
      if (row.space_id == null) return { searchId: row.search_id };
      const spaceId = data.spaceId();
      return !data.standalone() && spaceId && row.space_id === spaceId
        ? { spaceId, searchId: row.search_id }
        : null;
    },
    leftMs: () =>
      (data.rawSearch()?.lease_until_ms ?? 0) -
      (clock.now() + sync.getStatus().serverAheadMs),
    prepare: async (search) => {
      const ticket = searchActivationLog(device);
      if ((await ticket.unresolved(search.searchId)) || !ticket.current())
        return null;
      return capture(search, true);
    },
    renew: async (search) => {
      if (search === null) return;
      const previousLease = data.rawSearch()?.lease_until_ms;
      const result = await client.mutate(renewOpponentSearchMutation, search);
      if (result.ok)
        projection.renewed({ searchId: search.searchId, previousLease });
    },
  });
}
