import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import { type Accessor, untrack } from 'solid-js';

export const SEARCH_RENEWAL_MS = SEARCH_LEASE_MS / 3;
const SEARCH_MAX_BACKOFF_MS = 120_000;
const MAX_SEARCH_FAILURES = 6;
const MAX_SEARCH_TURNS = 1_000_000;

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
