import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ProfileMatchLeaderboardView } from '@product/game-matchmaking-client/profile-match-leaderboard-view';

import { fireEvent, screen, within } from '@solidjs/testing-library';

test('shared places show ties, your own row as You, and more players on request', () => {
  const entries = [
    { person: 'sasha', rank: 1, wins: 1, games: 3 },
    { person: 'taylor', rank: 1, wins: 1, games: 3 },
    { person: 'avery', rank: 3, wins: 0, games: 4 },
    { person: 'casey', rank: 3, wins: 0, games: 3 },
  ];
  const view = renderWithI18n(() => (
    <ProfileMatchLeaderboardView
      state={{ kind: 'ready', notice: null, values: { entries, games: [] } }}
      name={(person) => person}
      myId="avery"
      onRetry={() => Promise.resolve()}
    />
  ));
  const assertStanding = (player: string, expected: readonly string[]) => {
    const row = within(view.getByTestId(`profile-standing-${player}`));
    for (const value of expected) expect(row.getByText(value)).toBeDefined();
  };
  expect(view.getAllByRole('listitem')).toHaveLength(3);
  assertStanding('sasha', ['#1', 'sasha', '3 matches', '1 win']);
  assertStanding('taylor', ['#1', 'taylor', '3 matches', '1 win']);
  assertStanding('avery', ['#3', 'You', '4 matches', '0 wins']);
  view.getByRole('button', { name: 'Show more players' }).click();
  assertStanding('casey', ['#3', 'casey', '3 matches', '0 wins']);
  expect(view.getAllByRole('listitem')).toHaveLength(4);
  expect(view.queryByRole('button')).toBeNull();
  view.unmount();
});

function mountTwoGames() {
  const standing = (person: string, rank: number, wins: number) => ({
    person,
    rank,
    wins,
    games: 1,
  });
  const boards = {
    entries: [standing('alex', 1, 1), standing('sam', 1, 1)],
    games: [
      {
        id: 'game-a',
        name: 'Chess',
        speeds: ['blitz', 'rapid'] as const,
        entries: [standing('alex', 1, 1), standing('sam', 2, 0)],
      },
      {
        id: 'game-b',
        name: 'Connect Four',
        entries: [standing('sam', 1, 1), standing('alex', 2, 0)],
      },
    ],
  };
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <ProfileMatchLeaderboardView
          state={{ kind: 'ready', notice: null, values: boards }}
          myId="alex"
          readSpeed={() => () => ({
            kind: 'ready',
            notice: null,
            values: {
              entries: [standing('sam', 1, 0), standing('alex', 1, 0)],
            },
          })}
          name={(person) => person}
          onRetry={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

test('choosing a game clears the speed, then All games restores the shared place', () => {
  const view = mountTwoGames();
  const choose = (game: string) => {
    fireEvent.click(
      screen.getByRole('button', {
        name: /^Choose leaderboard game (?:All games|Chess|Connect Four)$/,
      })
    );
    fireEvent.click(screen.getByRole('option', { name: game }));
  };
  const rank = (person: string) =>
    within(view.getByTestId(`profile-standing-${person}`)).getByText(/^#\d+$/)
      .textContent;
  expect([rank('alex'), rank('sam')]).toEqual(['#1', '#1']);
  const speed = () => view.queryByTestId('profile-leaderboard-speed');
  expect(speed()).toBeNull();
  choose('Chess');
  expect([rank('alex'), rank('sam')]).toEqual(['#1', '#2']);
  fireEvent.click(
    screen.getByRole('button', { name: /^Choose leaderboard speed(?: .+)?$/ })
  );
  fireEvent.click(screen.getByRole('option', { name: 'Rapid' }));
  expect([rank('alex'), rank('sam')]).toEqual(['#1', '#1']);
  expect(speed()?.textContent).toContain('Rapid');
  choose('Connect Four');
  expect(speed()).toBeNull();
  expect([rank('alex'), rank('sam')]).toEqual(['#2', '#1']);
  choose('Chess');
  expect(speed()?.textContent).toContain('All speeds');
  expect([rank('alex'), rank('sam')]).toEqual(['#1', '#2']);
  choose('All games');
  expect([rank('alex'), rank('sam')]).toEqual(['#1', '#1']);
  view.unmount();
});

test('another profile keeps the viewer identity distinct from the owner rank', () => {
  const entries = [{ person: 'alex', rank: 1, wins: 2, games: 2 }];
  const outsideLeaders = { person: 'sam', rank: 31, wins: 0, games: 30 };
  const view = renderWithI18n(() => (
    <ProfileMatchLeaderboardView
      state={{
        kind: 'ready',
        notice: null,
        values: { entries, total: 31, outsideLeaders, games: [] },
      }}
      ownerId="sam"
      myId="alex"
      name={(id) => id}
      onRetry={() => Promise.resolve()}
    />
  ));
  expect(view.getByText(/#31 of 31/).textContent).toContain('sam');
  expect(
    within(view.getByTestId('profile-standing-alex')).getByText('You')
  ).toBeTruthy();
  expect(view.queryByText('Wins in your completed matched games')).toBeNull();
  view.unmount();
});

test('an unknown viewer sees no You label and each filter shows the profile owner’s own place', () => {
  const leader = { person: 'alex', rank: 1, wins: 1, games: 2 };
  const owner = { person: 'sam', rank: 26, wins: 0, games: 25 };
  const overall = { entries: [leader], total: 26, outsideLeaders: owner };
  const games = [
    { ...overall, id: 'game-a', name: 'Chess' },
    {
      entries: [
        { ...owner, rank: 1, games: 1 },
        { ...leader, wins: 0 },
      ],
      total: 2,
      id: 'game-b',
      name: 'Connect Four',
    },
  ];
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <ProfileMatchLeaderboardView
          state={{ kind: 'ready', notice: null, values: { ...overall, games } }}
          ownerId="sam"
          myId=""
          name={(id) => id}
          onRetry={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  try {
    for (const [game, place] of [
      ['Connect Four', /#1 of 2/],
      ['Chess', /#26 of 26/],
      ['All games', /#26 of 26/],
    ] as const) {
      fireEvent.click(
        view.getByRole('button', { name: /^Choose leaderboard game(?: .+)?$/ })
      );
      fireEvent.click(view.getByRole('option', { name: game }));
      expect(view.getByText(place).textContent).toContain('sam');
      expect(view.queryByText(/\bYou\b/)).toBeNull();
    }
  } finally {
    view.unmount();
  }
});
