import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  EMPTY_ACTIVITY,
  POPULATED_ACTIVITY,
} from '@product/game-matchmaking-client/profile-match-activity.example';
import {
  type MatchActivityState,
  ProfileMatchActivityView,
} from '@product/game-matchmaking-client/profile-match-activity-view';
import { cleanup, fireEvent, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('all-time figures stay distinct from the five dated match results', () => {
  const { container } = renderWithI18n(() => (
    <ProfileMatchActivityView
      state={POPULATED_ACTIVITY}
      onRetry={() => Promise.resolve()}
    />
  ));
  const view = within(container);
  expect(view.getByTestId('profile-matches-finished').textContent).toContain(
    '12'
  );
  const feed = within(view.getByTestId('profile-match-activity-feed'));
  expect(feed.getAllByText(/^Started /)).toHaveLength(5);
  expect(feed.getAllByText('Won')).toHaveLength(2);
  expect(feed.getAllByText('Lost')).toHaveLength(2);
  expect(feed.getAllByText('Draw')).toHaveLength(1);
});

test('an empty match record says there are no matches yet, with no row of zeros, and explains where to find an opponent', () => {
  const { container } = renderWithI18n(() => (
    <ProfileMatchActivityView
      state={EMPTY_ACTIVITY}
      onRetry={() => Promise.resolve()}
    />
  ));
  const view = within(container);
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
  expect(view.queryByTestId('profile-matches-won')).toBeNull();
  const empty = view.getByTestId('profile-match-activity-empty').textContent;
  expect(empty).toContain('No matches yet');
  expect(empty).toContain('Find an opponent in a space');
  expect(view.queryByTestId('profile-match-activity-feed')).toBeNull();
});

// regression: layout-shift-profile-match-reading
test('while the local database is still being read the cards keep their place', () => {
  const { container } = renderWithI18n(() => (
    <ProfileMatchActivityView
      state={{ stats: { kind: 'reading' }, history: { kind: 'reading' } }}
      onRetry={() => Promise.resolve()}
    />
  ));
  const view = within(container);
  expect(view.getByText('Match stats')).toBeDefined();
  expect(view.getByText('Recent match activity')).toBeDefined();
  expect(view.getByText('Finished')).toBeDefined();
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
});

test('stats stay readable while recent matches download, fail and retry', () => {
  const time = createHarnessClock();
  const [history, update] = createSignal<MatchActivityState['history']>({
    kind: 'not_downloaded',
    sync: 'downloading',
  });
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <ProfileMatchActivityView
          state={{ ...POPULATED_ACTIVITY, history: history() }}
          onRetry={async () => {
            update(POPULATED_ACTIVITY.history);
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const totals = view.getByTestId('profile-matches-finished');
  expect(totals.textContent).toContain('12');
  expect(view.queryByTestId('profile-match-activity-feed')).toBeNull();
  expect(view.queryByTestId('profile-match-activity-empty')).toBeNull();
  update({ kind: 'not_downloaded', sync: 'failed' });
  flush();
  expect(view.getByText('Match history couldn’t load')).toBeVisible();
  expect(view.getByTestId('profile-matches-finished')).toBe(totals);
  fireEvent.click(view.getByRole('button', { name: 'Try again' }));
  flush();
  expect(view.getByTestId('profile-match-activity-feed')).toBeVisible();
  expect(view.queryByText('Match history couldn’t load')).toBeNull();
  expect(view.getByTestId('profile-matches-finished')).toBe(totals);
});

test('offline stats do not suppress saved history or show empty figures', () => {
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <ProfileMatchActivityView
          state={{
            stats: { kind: 'not_downloaded', sync: 'offline' },
            history: {
              ...POPULATED_ACTIVITY.history,
              notice: { kind: 'failed', validatedAt: '2026-11-30T07:30:00Z' },
            },
          }}
          onRetry={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(view.getByText('Match stats aren’t on this device yet')).toBeVisible();
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
  expect(view.getByTestId('profile-match-activity-feed')).toBeVisible();
  expect(view.getByTestId('profile-saved-results').textContent).toContain(
    'Couldn’t refresh'
  );
});
