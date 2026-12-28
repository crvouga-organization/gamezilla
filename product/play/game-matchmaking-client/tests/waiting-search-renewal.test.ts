import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { keepSearchAlive } from '@product/game-matchmaking-client/use-multiplayer-controls';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import { createRoot, createSignal, flush } from 'solid-js';

const SECOND_MS = 1_000;

function waitForOpponent() {
  const time = createHarnessClock();
  const [search, setSearch] = createSignal<string | null>('search');
  const [updates, countUpdate] = createSignal(0);
  const renewedAt: number[] = [];
  const dispose = createRoot((end) => {
    keepSearchAlive({
      search: () => {
        updates();
        return search();
      },
      timers: time.timers,
      renew: async () => {
        renewedAt.push(time.clock.now() / SECOND_MS);
      },
    });
    return end;
  });
  flush();
  const pass = async (seconds: number, receive?: () => void) => {
    for (let second = 0; second < seconds; second += 1) {
      receive?.();
      flush();
      time.clock.advance(SECOND_MS);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return {
    renewedAt,
    pass,
    receiveUpdate: () => countUpdate((count) => count + 1),
    connect: (online: boolean) => {
      setSearch(online ? 'search' : null);
      flush();
    },
    dispose,
  };
}

// regression: waiting-search-lost-while-updates-arrive
test('a waiting search is renewed every ten seconds while the app receives updates', async () => {
  const wait = waitForOpponent();
  await wait.pass(SEARCH_LEASE_MS / SECOND_MS, wait.receiveUpdate);
  expect(wait.renewedAt).toEqual([10, 20, 30]);
  wait.dispose();
});

test('a device that was offline for a moment renews its search as soon as it is back', async () => {
  const wait = waitForOpponent();
  await wait.pass(19);
  wait.connect(false);
  await wait.pass(12);
  wait.connect(true);
  await wait.pass(10);
  expect(wait.renewedAt).toEqual([10, 31, 41]);
  wait.dispose();
});

test('a search that has ended is not renewed', async () => {
  const wait = waitForOpponent();
  await wait.pass(9);
  wait.connect(false);
  await wait.pass(30);
  expect(wait.renewedAt).toEqual([]);
  wait.dispose();
});
