import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import { type Accessor, untrack } from 'solid-js';

export const SEARCH_RENEWAL_MS = SEARCH_LEASE_MS / 3;

export type KeptSearch = {
  readonly spaceId: string;
  readonly searchId: string;
};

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
    let renewing = false;
    const keep = async (): Promise<void> => {
      if (renewing) return;
      renewing = true;
      try {
        const prepared = await args.prepare(search);
        if (active) await args.renew(prepared);
      } catch {
        return;
      } finally {
        renewing = false;
      }
    };
    untrack(() => {
      if (args.leftMs() <= SEARCH_LEASE_MS - SEARCH_RENEWAL_MS) void keep();
    });
    const timer = timers.setInterval(() => void keep(), SEARCH_RENEWAL_MS);
    return () => {
      active = false;
      timers.clearInterval(timer);
    };
  });
}
