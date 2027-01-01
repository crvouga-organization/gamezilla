import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  EMPTY_ACTIVITY,
  OFFLINE_ACTIVITY,
  POPULATED_ACTIVITY,
} from '@product/game-matchmaking-client/profile-match-activity.example';
import {
  type MatchActivityState,
  ProfileMatchActivityView,
} from '@product/game-matchmaking-client/profile-match-activity-view';
import { cleanup, fireEvent, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function activity(initial: MatchActivityState) {
  const time = createHarnessClock();
  const [state, setState] = createSignal(initial);
  const retry = mock(() => Promise.resolve());
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <ProfileMatchActivityView state={state()} onRetry={retry} />
      </TaskContext>
    </ClockProvider>
  ));
  const update = (next: MatchActivityState) => {
    setState(next);
    flush();
  };
  return { view, retry, update };
}

const failed = { kind: 'not_downloaded', sync: 'failed' } as const;
const offline = { kind: 'not_downloaded', sync: 'offline' } as const;
const saved = { kind: 'failed', validatedAt: '2026-11-30T07:30:00Z' } as const;

test.each([failed, offline])(
  'two unavailable sections share one explanation and retry (%s)',
  (missing) => {
    const { view, retry, update } = activity({
      stats: missing,
      history: missing,
    });
    expect(view.queryAllByRole('alert')).toHaveLength(1);
    expect(view.getByRole('alert').textContent).toContain(
      missing.sync === 'offline' ? 'aren’t on this device yet' : 'couldn’t load'
    );
    expect(view.queryByTestId('profile-match-activity-empty')).toBeNull();
    fireEvent.click(view.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    update(POPULATED_ACTIVITY);
    expect(view.queryByRole('alert')).toBeNull();
    expect(view.getByTestId('profile-match-activity-feed')).toBeVisible();
    expect(view.getByTestId('profile-matches-finished')).toBeVisible();
  }
);

test('different download failures name the affected sections and share one retry', () => {
  const { view, update } = activity({ stats: offline, history: failed });
  const message = () => view.getByRole('alert').textContent;
  expect(message()).toContain('Match stats aren’t on this device yet');
  expect(message()).toContain('Match history couldn’t load');
  update({ stats: failed, history: offline });
  expect(message()).toContain('Match stats couldn’t load');
  expect(message()).toContain('Match history isn’t on this device yet');
  expect(view.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('one privacy explanation covers two denied reads, while a single denial never hides a failure', () => {
  const denied = { kind: 'denied' } as const;
  const { view, update } = activity({ stats: denied, history: denied });
  expect(view.queryAllByText('They choose who can see this.')).toHaveLength(1);
  expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
  update({ stats: failed, history: denied });
  expect(view.getByText('Match history is private')).toBeVisible();
  expect(view.getByText('Match stats couldn’t load')).toBeVisible();
  expect(view.getByRole('button', { name: 'Try again' })).toBeEnabled();
  expect(view.queryByTestId('profile-match-activity-feed')).toBeNull();
});

test('a saved date is shared only for the same status and validation time', () => {
  const { view, update } = activity(OFFLINE_ACTIVITY);
  const captions = () => view.queryAllByTestId('profile-saved-results');
  expect(captions()).toHaveLength(1);
  expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
  const stats = { ...POPULATED_ACTIVITY.stats, notice: saved };
  update({ ...OFFLINE_ACTIVITY, stats });
  expect(captions()).toHaveLength(2);
  expect(view.getByRole('button', { name: 'Try again' })).toBeVisible();
  update({
    stats,
    history: {
      ...POPULATED_ACTIVITY.history,
      notice: { ...saved, validatedAt: '2026-10-12T13:00:00Z' },
    },
  });
  expect(captions()).toHaveLength(2);
  expect(captions()[0]?.textContent).toContain('Nov');
  expect(captions()[1]?.textContent).toContain('Oct');
  expect(view.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('retrying a failed refresh keeps the saved results in place', () => {
  const history = { ...POPULATED_ACTIVITY.history, notice: saved };
  const { view, update, retry } = activity({ ...POPULATED_ACTIVITY, history });
  const feed = view.getByTestId('profile-match-activity-feed');
  const totals = view.getByTestId('profile-matches-finished');
  const button = view.getByRole('button', { name: 'Try again' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(feed.textContent).toContain('Battleship');
  expect(view.getByTestId('profile-match-activity-feed')).toBe(feed);
  update({
    stats: { ...POPULATED_ACTIVITY.stats, notice: { ...saved } },
    history,
  });
  expect(view.getByTestId('profile-saved-results').textContent).toContain(
    'Nov'
  );
  expect(view.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(view.getByTestId('profile-match-activity-feed')).toBe(feed);
  update(POPULATED_ACTIVITY);
  expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(view.queryByTestId('profile-saved-results')).toBeNull();
  expect(view.getByTestId('profile-matches-finished')).toBe(totals);
  expect(view.getByTestId('profile-match-activity-feed')).toBe(feed);
});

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
  const { view, retry } = activity({
    stats: offline,
    history: { ...POPULATED_ACTIVITY.history, notice: saved },
  });
  expect(view.getByText('Match stats aren’t on this device yet')).toBeVisible();
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
  expect(view.getByTestId('profile-match-activity-feed')).toBeVisible();
  expect(view.getByTestId('profile-saved-results').textContent).toContain(
    'Couldn’t refresh'
  );
  const button = view.getByRole('button', { name: 'Try again' });
  expect(view.getByRole('alert')).toContainElement(button);
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(1);
});
