import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { useSearchProjection } from '@product/game-matchmaking-client/use-search-projection';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import { createRaceHarness, searchRow } from './optimistic-search-fixture';

afterEach(cleanup);

function mountSearch() {
  const h = createRaceHarness({});
  const { clock, timers } = createHarnessClock({ startMs: 5000 });
  const control = createControllableLifecycle();
  const requests: string[] = [];
  const engine = fakeSyncEngine({
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
    subscribeQuery(name, params, options) {
      expect(params).toEqual({});
      expect(options).toEqual({ asksAgain: true });
      requests.push(name);
      return { unsubscribe: () => {}, waitForFirstSync: async () => {} };
    },
  });
  let view: ReturnType<typeof useSearchProjection> | undefined;
  function Probe() {
    view = useSearchProjection(
      { rawSearch: h.reads.rawSearch, seeksForSpace: () => true },
      h.optimistic
    );
    return null;
  }
  render(() => (
    <AppLifecycleProvider value={control.lifecycle}>
      <ClockProvider clock={clock} timers={timers}>
        <SyncEngineProvider value={engine}>
          <Probe />
        </SyncEngineProvider>
      </ClockProvider>
    </AppLifecycleProvider>
  ));
  flush();
  return {
    ...h,
    ...control,
    requests,
    renew: (searchId: string, previousLease: number) =>
      view?.renewed({ searchId, previousLease }),
    pass(ms: number) {
      flush();
      clock.advance(ms);
      flush();
    },
    [Symbol.dispose]: h.dispose,
  };
}

test('an accepted start missing its projection expires without inventing a lease', async () => {
  using h = mountSearch();
  await h.begin('first', 'fixture/5+0');
  h.pass(2000);
  expect(h.requests).toEqual(['chessMultiplayerSession']);
  expect(h.search()?.standing).toBe('waiting');
  h.pass(SEARCH_LEASE_MS);
  expect(h.search()).toBeNull();
  expect(h.optimistic.searchSession.active).toBeNull();
  expect(h.requests).toHaveLength(2);
  h.pass(10 * SEARCH_LEASE_MS);
  expect(h.requests).toHaveLength(2);
  expect(h.calls).toEqual(['findChessOpponent']);
});

test('pending admission and unconfirmed withdrawal never count as an accepted start', () => {
  using h = mountSearch();
  const attempt = {
    requestId: 'first',
    timeControl: 'fixture/5+0',
    joinedAtMs: 5000,
    previousGameId: null,
  };
  const token = h.optimistic.startSearch({ ...attempt, reconciling: true });
  h.pass(SEARCH_LEASE_MS);
  h.optimistic.searchSession.active = {
    ...attempt,
    expectedSearchId: 'unconfirmed',
    unconfirmed: true,
  };
  h.optimistic.finishSearchReconcile(token);
  h.pass(SEARCH_LEASE_MS);
  expect(h.requests).toEqual([]);
  expect(h.optimistic.searchSession.active?.unconfirmed).toBeTrue();
});

test('delivered starts, renewed leases and replacements cancel the fallback read', async () => {
  using h = mountSearch();
  h.pass(SEARCH_LEASE_MS);
  await h.begin('first', 'fixture/5+0');
  h.pass(100);
  h.syncLocal();
  const wait = { ...searchRow('second', 'waiting'), lease_until_ms: 90_000 };
  h.receive(wait);
  h.renew('second', 90_000);
  h.pass(100);
  const advanced = { ...wait, lease_until_ms: 100_000 };
  h.receive(advanced);
  h.renew('second', 100_000);
  h.pass(100);
  h.receive(searchRow('third', 'waiting'));
  h.pass(2 * SEARCH_LEASE_MS);
  expect(h.requests).toEqual([]);
  expect(h.search()?.search_id).toBe('third');
});

test('a missed renewal update checks only the held session once, then waits for another command', () => {
  using h = mountSearch();
  const wait = { ...searchRow('first', 'waiting'), lease_until_ms: 35_000 };
  h.receive(wait);
  h.renew('first', 35_000);
  h.pass(9000);
  expect(h.requests).toEqual(['chessMultiplayerSession']);
  h.renew('first', 35_000);
  h.pass(9000);
  expect(h.requests).toEqual([
    'chessMultiplayerSession',
    'chessMultiplayerSession',
  ]);
});

test('a late renewal acknowledgement checks an expired row once without extending it', () => {
  using h = mountSearch();
  const wait = { ...searchRow('first', 'waiting'), lease_until_ms: 35_000 };
  h.receive(wait);
  h.pass(SEARCH_LEASE_MS);
  h.receive({ ...wait, standing: 'ended' });
  h.renew('first', 35_000);
  h.pass(2000);
  expect(h.search()?.standing).toBe('ended');
  h.setOnline(false);
  h.pass(100);
  h.setOnline(true);
  h.pass(SEARCH_LEASE_MS);
  expect(h.requests).toEqual(['chessMultiplayerSession']);
});

test('only a player who left while waiting checks on return after expiry', () => {
  using h = mountSearch();
  h.setOnline(false);
  h.pass(100);
  h.setOnline(true);
  h.pass(100);
  expect(h.requests).toEqual([]);
  h.receive(searchRow('first', 'waiting'));
  h.setForeground(false);
  h.pass(SEARCH_LEASE_MS);
  h.receive(searchRow('first', 'ended'));
  expect(h.requests).toEqual([]);
  h.setForeground(true);
  h.pass(SEARCH_LEASE_MS);
  expect(h.requests).toEqual(['chessMultiplayerSession']);
});
