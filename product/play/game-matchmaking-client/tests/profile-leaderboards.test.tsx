import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ProfileLeaderboardsView } from '@product/game-matchmaking-client/profile-leaderboards-view';
import { ProfileMatchLeaderboardView } from '@product/game-matchmaking-client/profile-match-leaderboard-view';
import { RatingLeaderboardView } from '@product/game-matchmaking-client/rating-leaderboard-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const entries = [
  { person: 'mika', rank: 1, games: 3, wins: 2 },
  { person: 'avery', rank: 2, games: 3, wins: 1 },
];
const games = [
  { id: 'a', name: 'Chess', speeds: ['rapid', 'daily'] as const, entries },
  { id: 'b', name: 'Connect Four', entries },
];

function Wins() {
  return (
    <ProfileMatchLeaderboardView
      state={{ kind: 'ready', notice: null, values: { entries, games } }}
      myId="mika"
      name={(name) => name}
      readSpeed={({ speed }) =>
        () => ({
          kind: 'ready',
          notice: null,
          values: {
            entries: [
              {
                person: 'mika',
                rank: 1,
                games: 1,
                wins: speed === 'daily' ? 1 : 0,
              },
            ],
          },
        })}
      onRetry={() => Promise.resolve()}
    />
  );
}

function mount(available = true) {
  const time = createHarnessClock();
  const [ratings, setRatings] = createSignal(available);
  const [failed, fail] = createSignal(false);
  const retry = mock(() => {
    fail(false);
  });
  const read = mock(() => undefined);
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <ProfileLeaderboardsView
          hasRatings={ratings()}
          wins={<Wins />}
          rating={
            <RatingLeaderboardView
              options={[
                { value: 'rapid', label: 'Chess · Rapid' },
                { value: 'puzzles:', label: 'Chess · Puzzles' },
              ]}
              onPrivacy={() => undefined}
              onRetry={retry}
              read={(filter) => {
                read();
                return () =>
                  failed()
                    ? { kind: 'not_downloaded', sync: 'failed' }
                    : {
                        kind: 'ready',
                        notice: null,
                        values: {
                          limited: false,
                          entries: [],
                          self: {
                            rating: null,
                            rank: null,
                            hidden: false,
                            games: filter().pool === 'puzzles:' ? null : 4,
                          },
                        },
                      };
              }}
            />
          }
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { view, read, fail, retry, setRatings };
}

function select(name: string) {
  fireEvent.click(screen.getByRole('radio', { name }));
  flush();
}

function choose(label: RegExp, name: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
  fireEvent.click(screen.getByRole('option', { name }));
  flush();
}

test('switching rankings mounts one set of results and restores each game, speed and audience', () => {
  const { view, read } = mount();
  expect(read).not.toHaveBeenCalled();
  expect(view.getByTestId('profile-leaderboard-game').textContent).toContain(
    'All games'
  );
  expect(view.queryByTestId('rating-pool')).toBeNull();
  choose(/Choose leaderboard game/, 'Chess');
  choose(/Choose leaderboard speed/, 'Daily');
  select('Rating');
  expect(read).toHaveBeenCalledTimes(1);
  expect(view.queryByTestId('profile-match-leaderboard')).toBeNull();
  expect(
    view.getByRole('radio', { name: 'Friends', checked: true })
  ).toBeVisible();
  expect(view.getByTestId('rating-placement').textContent).toContain(
    '4 of 12 rated games'
  );
  select('Everyone');
  choose(/Choose rating board/, 'Chess · Puzzles');
  select('Match wins');
  expect(view.queryByTestId('rating-placement')).toBeNull();
  expect(view.queryByText('Everyone')).toBeNull();
  expect(view.queryByText('Stats & leaderboards privacy')).toBeNull();
  expect(view.getByTestId('profile-leaderboard-game').textContent).toContain(
    'Chess'
  );
  expect(view.getByTestId('profile-leaderboard-speed').textContent).toContain(
    'Daily'
  );
  expect(view.getByTestId('profile-standing-mika').textContent).toContain(
    '1 win'
  );
  select('Rating');
  expect(
    view.getByRole('radio', { name: 'Everyone', checked: true })
  ).toBeVisible();
  expect(view.getByTestId('rating-pool').textContent).toContain(
    'Chess · Puzzles'
  );
  expect(view.getByTestId('rating-placement').textContent).toContain(
    'rated puzzles'
  );
  select('Match wins');
  choose(/Choose leaderboard game/, 'All games');
  expect(view.queryByTestId('profile-leaderboard-speed')).toBeNull();
  expect(view.getByTestId('profile-standing-mika').textContent).toContain(
    '2 wins'
  );
});

test('missing rating options leave wins usable, and failed ratings can be retried or left', () => {
  const { view, read, fail, retry, setRatings } = mount(false);
  expect(view.queryByRole('radio')).toBeNull();
  expect(view.getByTestId('profile-standing-mika')).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  setRatings(true);
  fail(true);
  flush();
  select('Rating');
  expect(view.queryByRole('listitem')).toBeNull();
  expect(view.getByText('Ratings unavailable')).toBeVisible();
  select('Match wins');
  expect(view.queryByText('Ratings unavailable')).toBeNull();
  expect(view.getByTestId('profile-standing-mika')).toBeVisible();
  select('Rating');
  fireEvent.click(view.getByRole('button', { name: 'Try again' }));
  flush();
  expect(retry).toHaveBeenCalledTimes(1);
  expect(view.getByTestId('rating-placement')).toBeVisible();
  expect(view.getByText(/No ratings from friends/)).toBeVisible();
  setRatings(false);
  flush();
  expect(view.queryByRole('radio')).toBeNull();
  expect(view.queryByTestId('rating-placement')).toBeNull();
  expect(view.getByTestId('profile-standing-mika')).toBeVisible();
});
