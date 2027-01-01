import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { useCurrentSearch } from '@product/game-matchmaking-client/use-current-search';
import type { MultiplayerSearchRow } from '@product/game-matchmaking-client/use-multiplayer-data';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

afterEach(cleanup);

const WAIT: MultiplayerSearchRow = {
  search_id: 'first',
  time_control: '5+0',
  standing: 'waiting',
  joined_at_ms: 0,
  lease_until_ms: 30_000,
};

function mountSearch(initial: MultiplayerSearchRow, serverAheadMs = 0) {
  const { clock, timers } = createHarnessClock();
  const engine = fakeSyncEngine({
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, serverAheadMs }),
      subscribe: () => () => undefined,
    },
  });
  const [rows, setRows] = createSignal([initial]);
  let current: ReturnType<typeof useCurrentSearch> = () => null;
  function Probe() {
    current = useCurrentSearch(rows);
    return null;
  }
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <SyncEngineProvider value={engine}>
        <Probe />
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();
  return {
    clock,
    current,
    update(...next: MultiplayerSearchRow[]) {
      setRows(next);
      flush();
    },
    advance(ms: number) {
      clock.advance(ms);
      flush();
    },
  };
}

test('a stale wait ends at the server deadline without a query update', () => {
  const view = mountSearch(WAIT, 5000);
  view.advance(24_999);
  expect(view.current()).toBe(WAIT);
  view.advance(1);
  expect(view.current()).toEqual({ ...WAIT, standing: 'ended' });
  expect(WAIT.standing).toBe('waiting');
  expect(view.clock.nextDueAt()).toBeNull();
});

test('a cached wait without a known deadline survives until the lease arrives', () => {
  const cached = { ...WAIT, lease_until_ms: null };
  const view = mountSearch(cached, 5000);
  expect(view.current()).toBe(cached);
  expect(view.clock.nextDueAt()).toBeNull();
  view.update(WAIT);
  expect(view.current()).toBe(WAIT);
  expect(view.clock.nextDueAt()).toBe(25_000);
});

test('a renewal replaces the old deadline and a later sync can restore the wait', () => {
  const view = mountSearch(WAIT);
  view.advance(20_000);
  const renewed = { ...WAIT, lease_until_ms: 50_000 };
  view.update(renewed);
  view.advance(10_000);
  expect(view.current()).toBe(renewed);
  view.advance(20_000);
  expect(view.current()?.standing).toBe('ended');
  const refreshed = { ...WAIT, lease_until_ms: 70_000 };
  view.update(refreshed);
  expect(view.current()).toBe(refreshed);
  expect(view.clock.nextDueAt()).toBe(70_000);
  cleanup();
  expect(view.clock.nextDueAt()).toBeNull();
});

test('an expired lease cannot hide a match or affect a replacement search', () => {
  const view = mountSearch(WAIT, 31_000);
  expect(view.current()?.standing).toBe('ended');
  const matched = { ...WAIT, standing: 'matched', match_id: 'game' };
  view.update(matched);
  expect(view.current()).toBe(matched);
  const next = { ...WAIT, search_id: 'second', lease_until_ms: 61_000 };
  view.update(next);
  expect(view.current()).toBe(next);
  view.update();
  expect(view.current()).toBeNull();
  expect(view.clock.nextDueAt()).toBeNull();
});
