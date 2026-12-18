import type { Timers } from '@pkgs/clock-shared-ts/types';
import { createQueryNetworkRetry } from './query-network-retry';

export type UntilReachable = (signal: AbortSignal) => Promise<void> | undefined;

export type UnpromptedReads = ReturnType<typeof createUnpromptedReads>;

type Scopes = 'all' | readonly string[];

type Reader = {
  readonly signal: () => AbortSignal;
  readonly ask: (scopes: Scopes) => void;
};

function createAskOnceReachable(
  untilReachable: UntilReachable | undefined,
  reader: Reader
): (scopes: Scopes) => void {
  let holding = false;
  const release = (): void => {
    holding = false;
  };
  return (scopes) => {
    if (holding) return;
    const reached = untilReachable?.(reader.signal());
    if (reached === undefined) {
      reader.ask(scopes);
      return;
    }
    holding = true;
    void reached.then(() => {
      release();
      reader.ask('all');
    }, release);
  };
}

export function createUnpromptedReads(
  options: {
    readonly timers: Timers;
    readonly untilReachable?: UntilReachable | undefined;
  },
  reader: Reader
) {
  const ask = createAskOnceReachable(options.untilReachable, reader);
  return {
    retry: createQueryNetworkRetry(options.timers, () => ask('all')),
    reconcile: ask,
  };
}
