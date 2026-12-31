import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { RatingLeaderboardView } from '@product/game-matchmaking-client/rating-leaderboard-view';
import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

test('ratings open among friends, switch to everyone and hide provisional puzzle numbers', () => {
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <RatingLeaderboardView
          options={[
            { label: 'Race · Blitz', value: 'blitz' },
            { label: 'Race · Puzzles', value: 'puzzles:' },
          ]}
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
  expect(view.getByText(/40 points behind/)).toBeDefined();
  fireEvent.click(view.getByText('Everyone'));
  flush();
  expect(view.queryByText('June')).toBeNull();
  expect(view.getByText('Morgan')).toBeDefined();
  fireEvent.click(view.getByRole('button', { name: /Choose rating board/ }));
  fireEvent.click(screen.getByRole('option', { name: 'Race · Puzzles' }));
  flush();
  expect(view.getByText(/Provisional/)).toBeDefined();
  expect(view.queryByText('Morgan')).toBeNull();
  expect(view.queryByText(/1810/)).toBeNull();
  view.unmount();
});
