import { afterEach, describe, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  type KeptSearch,
  SEARCH_RENEWAL_MS,
  useKeptSearch,
} from '@product/game-matchmaking-client/use-kept-search';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const SEARCH: KeptSearch = { spaceId: 'space', searchId: 'search' };
const SECOND_MS = 1_000;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 64; turn += 1) await Promise.resolve();
}

function waitForOpponent(options: {
  readonly leftMs?: number;
  readonly renew?: (search: KeptSearch) => Promise<unknown>;
}) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const [search, setSearch] = createSignal<KeptSearch | null>(SEARCH);
  const [news, setNews] = createSignal(0);
  const renewedAt: number[] = [];
  function Probe() {
    useKeptSearch({
      search: () => {
        news();
        const current = search();
        return current === null ? null : { ...current };
      },
      leftMs: () => options.leftMs ?? SEARCH_LEASE_MS,
      prepare: (kept) => Promise.resolve(kept),
      renew: async (kept) => {
        renewedAt.push(clock.now());
        await options.renew?.(kept);
      },
    });
    return null;
  }
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  return {
    renewedAt,
    stop: () => {
      setSearch(null);
      flush();
    },
    pass: async (ms: number, whileWaiting: () => void = () => undefined) => {
      for (let second = 0; second < ms / SECOND_MS; second += 1) {
        clock.advance(SECOND_MS);
        whileWaiting();
        flush();
        await settle();
      }
    },
    hearNews: () => setNews((n) => n + 1),
  };
}

describe('a search for an opponent', () => {
  // regression: a-search-ended-while-somebody-waited
  test('stays alive while other news arrives every second', async () => {
    const waiting = waitForOpponent({});
    await waiting.pass(SEARCH_LEASE_MS, waiting.hearNews);
    expect(waiting.renewedAt).toEqual([
      SEARCH_RENEWAL_MS,
      2 * SEARCH_RENEWAL_MS,
      3 * SEARCH_RENEWAL_MS,
    ]);
  });

  test('is renewed at once by somebody who comes back late', async () => {
    const waiting = waitForOpponent({ leftMs: 5 * SECOND_MS });
    await settle();
    expect(waiting.renewedAt).toEqual([0]);
  });

  test('is renewed again after a renewal failed', async () => {
    const waiting = waitForOpponent({
      renew: () => Promise.reject(new Error('no connection')),
    });
    await waiting.pass(2 * SEARCH_RENEWAL_MS);
    expect(waiting.renewedAt).toHaveLength(2);
  });

  test('is left alone once nobody waits for it', async () => {
    const waiting = waitForOpponent({});
    await waiting.pass(SEARCH_RENEWAL_MS);
    waiting.stop();
    await waiting.pass(SEARCH_LEASE_MS);
    expect(waiting.renewedAt).toEqual([SEARCH_RENEWAL_MS]);
  });

  test('backs off exponentially on repeated renewal failures and stops at the cap', async () => {
    const waiting = waitForOpponent({
      renew: () => Promise.reject(new Error('no connection')),
    });
    await waiting.pass(400_000);
    expect(waiting.renewedAt).toEqual([
      10_000, 20_000, 40_000, 80_000, 160_000, 280_000,
    ]);
  });
});
