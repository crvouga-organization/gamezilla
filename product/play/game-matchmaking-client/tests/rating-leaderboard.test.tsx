import { expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { QueryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { RatingLeaderboardView } from '@product/game-matchmaking-client/rating-leaderboard-view';
import type { RatingBoard } from '@product/game-matchmaking-shared/profile-match-queries';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const options = [
  { label: 'Race · Blitz', value: 'blitz' },
  { label: 'Race · Puzzles', value: 'puzzles:' },
];

test('privacy appears after the rating board settles, even when offline', () => {
  const time = createHarnessClock();
  const [state, setState] = createSignal<QueryRegion<never>>({
    kind: 'reading',
  });
  const openPrivacy = mock(() => undefined);
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <RatingLeaderboardView
          options={options}
          read={() => state}
          onRetry={() => undefined}
          onPrivacy={openPrivacy}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const label = 'Stats & leaderboards privacy';
  expect(view.queryByText(label)).toBeNull();
  setState({ kind: 'not_downloaded', sync: 'downloading' });
  flush();
  expect(view.queryByText(label)).toBeNull();
  setState({ kind: 'not_downloaded', sync: 'offline' });
  flush();
  fireEvent.click(view.getByText(label));
  expect(openPrivacy).toHaveBeenCalledTimes(1);
  view.unmount();
});

test('ratings open among friends, switch to everyone and hide provisional puzzle numbers', () => {
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <RatingLeaderboardView
          options={options}
          onRetry={() => undefined}
          onPrivacy={() => undefined}
          read={(filter) => () => ({
            kind: 'ready',
            notice: null,
            values:
              filter().pool === 'puzzles:'
                ? {
                    entries: [],
                    limited: false,
                    self: {
                      rank: null,
                      rating: null,
                      games: null,
                      hidden: false,
                    },
                  }
                : {
                    entries: [
                      {
                        rank: 1,
                        person: 'a',
                        name:
                          filter().audience === 'friends' ? 'June' : 'Morgan',
                        mine: false,
                        rating: 1850,
                      },
                    ],
                    limited: false,
                    self: { rank: 2, rating: 1810, games: 20, hidden: false },
                  },
          })}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(view.getByText('June')).toBeDefined();
  expect(view.getByText('Stats & leaderboards privacy')).toBeDefined();
  expect(view.getByText(/40 points behind/)).toBeDefined();
  fireEvent.click(view.getByText('Everyone'));
  flush();
  expect(view.queryByText('June')).toBeNull();
  expect(view.getByText('Morgan')).toBeDefined();
  fireEvent.click(view.getByRole('button', { name: /Choose rating board/ }));
  fireEvent.click(screen.getByRole('option', { name: 'Race · Puzzles' }));
  flush();
  expect(view.getByText(/Provisional/)).toBeDefined();
  expect(view.getByText('No public ratings for this board yet.')).toBeVisible();
  expect(view.queryByText('Morgan')).toBeNull();
  expect(view.queryByText(/1810/)).toBeNull();
  view.unmount();
});

function mountPrivateRating() {
  const time = createHarnessClock();
  const retry = mock(() => undefined);
  const openPrivacy = mock(() => undefined);
  const [notice, changeNotice] = createSignal<'failed' | 'offline' | null>(
    null
  );
  const [denied, deny] = createSignal(false);
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <RatingLeaderboardView
          options={options}
          onRetry={retry}
          onPrivacy={openPrivacy}
          read={(filter) => (): QueryRegion<RatingBoard> => {
            if (denied()) return { kind: 'denied' };
            const hidden = filter().audience === 'everyone';
            const kind = notice();
            return {
              kind: 'ready',
              notice: kind
                ? { kind, validatedAt: '2026-12-01T00:00:00Z' }
                : null,
              values: {
                self: {
                  rank: hidden ? null : 1,
                  rating: 1532,
                  games: 16,
                  hidden,
                },
                entries: hidden
                  ? []
                  : [
                      {
                        rank: 1,
                        person: 'me',
                        name: 'Me',
                        mine: true,
                        rating: 1532,
                      },
                      {
                        rank: 2,
                        person: 'a',
                        name: 'June',
                        mine: false,
                        rating: 1480,
                      },
                    ],
                limited: false,
              },
            };
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { view, retry, openPrivacy, changeNotice, deny };
}

test('a hidden public rating stays personal and links to privacy', () => {
  const { view, openPrivacy } = mountPrivateRating();
  try {
    fireEvent.click(view.getByText('Everyone'));
    flush();
    const placement = view.getByTestId('rating-placement');
    expect(placement.textContent).toContain('1532');
    expect(placement.textContent).toContain('Hidden from public rankings');
    expect(placement.textContent).not.toContain('#');
    expect(view.queryByText(/^No (public|settled) ratings/)).toBeNull();
    expect(view.queryByRole('listitem')).toBeNull();
    fireEvent.click(view.getByText('Stats & leaderboards privacy'));
    expect(openPrivacy).toHaveBeenCalledTimes(1);
    fireEvent.click(view.getByText('Friends'));
    flush();
    expect(view.getByText('June')).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('a failed refresh or denial withholds saved names and scores', () => {
  const { view, retry, changeNotice, deny } = mountPrivateRating();
  try {
    expect(view.getByText('June')).toBeVisible();
    changeNotice('failed');
    flush();
    expect(view.queryByText('June')).toBeNull();
    expect(view.queryByText(/1532/)).toBeNull();
    expect(view.getByText(/Check your connection/)).toBeVisible();
    fireEvent.click(view.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    changeNotice('offline');
    flush();
    expect(view.getByText(/You're offline/)).toBeVisible();
    expect(view.queryByText('June')).toBeNull();
    deny(true);
    flush();
    expect(view.getByText(/can’t see ratings/)).toBeVisible();
    expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(view.queryByTestId('rating-placement')).toBeNull();
  } finally {
    view.unmount();
  }
});
