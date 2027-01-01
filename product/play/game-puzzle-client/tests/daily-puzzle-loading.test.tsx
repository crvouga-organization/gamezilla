import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  DailyPuzzleProblem,
  useDailyPuzzleLoading,
} from '@product/game-puzzle-client/daily-puzzle-loading';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function openDaily() {
  const time = createHarnessClock();
  const [day, setDay] = createSignal<number | null>(31);
  const [pending, setPending] = createSignal(true);
  const [status, setStatus] = createSignal(INITIAL_SYNC_STATUS);
  const refresh = Promise.withResolvers<void>();
  let requests = 0;
  function Waiting() {
    const loading = useDailyPuzzleLoading(
      {
        status,
        refreshQueries: () => {
          requests++;
          return refresh.promise;
        },
      },
      day,
      pending
    );
    return (
      <Show when={loading.issue()} keyed>
        {(issue) => (
          <DailyPuzzleProblem
            issue={issue}
            onRetry={loading.retry}
            onArchive={() => setDay(null)}
          />
        )}
      </Show>
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <Waiting />
      </TaskContext>
    </ClockProvider>
  ));
  return {
    ...time,
    setPending,
    setDay,
    setStatus,
    refresh,
    requests: () => requests,
    retry: () => fireEvent.click(screen.getByTestId('daily-puzzle-retry')),
  };
}

test('an answered but missing edition stays unavailable instead of timing out later', () => {
  const daily = openDaily();
  daily.setPending(false);
  flush();
  expect(screen.getByTestId('daily-puzzle-unavailable')).toBeVisible();
  daily.clock.advance(65_000);
  flush();
  expect(screen.getByTestId('daily-puzzle-unavailable')).toBeVisible();
  expect(screen.queryByTestId('daily-puzzle-failed')).toBeNull();
});

test('a stalled request offers a bounded retry and accepts a late puzzle', () => {
  const daily = openDaily();
  expect(screen.queryByTestId('daily-puzzle-retry')).toBeNull();
  daily.clock.advance(15_000);
  flush();
  expect(screen.getByTestId('daily-puzzle-failed')).toBeVisible();
  daily.retry();
  flush();
  expect(daily.requests()).toBe(1);
  expect(screen.queryByTestId('daily-puzzle-failed')).toBeNull();
  daily.clock.advance(15_000);
  flush();
  expect(screen.getByTestId('daily-puzzle-failed')).toBeVisible();
  daily.setDay(null);
  flush();
  expect(screen.queryByTestId('daily-puzzle-retry')).toBeNull();
});

test('failed loads keep internal details private and changing days forgets the old retry', async () => {
  const daily = openDaily();
  daily.setStatus({ ...INITIAL_SYNC_STATUS, lastError: 'raw sync error' });
  flush();
  expect(screen.getByTestId('daily-puzzle-failed')).toBeVisible();
  expect(screen.queryByText('raw sync error')).toBeNull();
  daily.retry();
  flush();
  daily.setDay(32);
  daily.setStatus(INITIAL_SYNC_STATUS);
  flush();
  daily.refresh.reject(new Error('old request'));
  await Promise.resolve();
  flush();
  expect(daily.requests()).toBe(1);
  expect(screen.queryByTestId('daily-puzzle-retry')).toBeNull();
  cleanup();
  expect(daily.clock.pendingOneShotCount()).toBe(0);
});

test('a rejected refresh offers another try and an escape to the archive', async () => {
  const daily = openDaily();
  daily.setPending(false);
  flush();
  daily.retry();
  flush();
  daily.refresh.reject(new Error('private error description'));
  await Promise.resolve();
  flush();
  const notice = screen.getByTestId('daily-puzzle-failed');
  expect(notice.textContent).not.toContain('private error description');
  expect(screen.getByTestId('daily-puzzle-retry')).toBeVisible();
  fireEvent.click(screen.getByText('Daily Puzzle Archive'));
  flush();
  expect(screen.queryByTestId('daily-puzzle-failed')).toBeNull();
});
