import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ProfileMatchLeaderboardView } from '@product/game-matchmaking-client/profile-match-leaderboard-view';
import { boardOf } from '@product/game-matchmaking-shared/profile-match-standings';
import { fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';

function standings(scores: readonly number[]) {
  const matches = scores.flatMap((wins, index) =>
    Array.from({ length: wins }, () => ({
      white_id: `player-${index}`,
      black_id: 'owner',
      outcome: 'white',
    }))
  );
  return boardOf(matches, 'owner');
}

function mount(viewer: string, board = standings([5, 4, 2, 2, 2, 1])) {
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <ProfileMatchLeaderboardView
          state={{
            kind: 'ready',
            notice: null,
            values: {
              ...board,
              games: [
                {
                  ...standings([4, 4, 1, 1, 1]),
                  id: 'timed',
                  name: 'Timed',
                  speeds: ['rapid', 'daily'],
                },
                { ...standings([1, 1]), id: 'open', name: 'Untimed' },
              ],
            },
          }}
          ownerId="owner"
          myId={viewer}
          readSpeed={({ speed }) =>
            () => ({
              kind: 'ready',
              notice: null,
              values:
                speed === 'rapid' ? standings([1, 1, 1, 1]) : standings([1]),
            })}
          name={(id) => id}
          onRetry={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

function choose(control: string, name: string) {
  click(new RegExp(`^${control}(?: .+)?$`));
  fireEvent.click(screen.getByRole('option', { name }));
  flush();
}

function ranks() {
  return screen
    .getAllByRole('listitem')
    .map((row) => within(row).getByText(/^#\d+$/).textContent);
}

test('a viewer can find a shared place on another profile and return to the expanded leaders', () => {
  const view = mount('player-3');
  try {
    expect(ranks()).toEqual(['#1', '#2', '#3']);
    click('Show more players');
    click('Find my place');
    expect(ranks()).toEqual(['#3', '#3', '#3']);
    expect(view.getByTestId('profile-standing-player-3').textContent).toContain(
      'You'
    );
    expect(view.getByRole('status').textContent).toBe(
      'You’re #3 · 3 wins behind first place'
    );
    expect(view.getByText(/#7 of 7/).textContent).toContain('owner');
    click('Show leaders');
    expect(ranks()).toEqual(['#1', '#2', '#3', '#3', '#3', '#6']);
    click('Show more players');
    expect(view.getByTestId('profile-standing-owner')).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('game and speed changes reset the comparison and only offer the selected pool’s places', () => {
  const view = mount('player-3');
  try {
    click('Find my place');
    choose('Choose leaderboard game', 'Timed');
    expect(ranks()).toEqual(['#1', '#1', '#3']);
    click('Find my place');
    expect(view.getByRole('status').textContent).toContain(
      '3 wins behind first place'
    );
    choose('Choose leaderboard speed', 'Rapid');
    click('Find my place');
    expect(view.getByRole('status').textContent).toBe(
      'You’re #1 · Tied for first place'
    );
    expect(ranks()).toEqual(['#1', '#1', '#5']);
    choose('Choose leaderboard speed', 'Daily');
    expect(ranks()).toEqual(['#1', '#2']);
    expect(view.queryByRole('button', { name: 'Find my place' })).toBeNull();
    expect(view.queryByText('You')).toBeNull();
    choose('Choose leaderboard game', 'Untimed');
    expect(view.queryByRole('button', { name: 'Find my place' })).toBeNull();
    expect(ranks()).toEqual(['#1', '#1', '#3']);
  } finally {
    view.unmount();
  }
});

test('an owner outside the returned leaders compares with first place without invented neighbors', () => {
  const view = mount('owner', standings(Array.from({ length: 30 }, () => 1)));
  try {
    click('Find my place');
    expect(ranks()).toEqual(['#1', '#31']);
    expect(view.getByRole('status').textContent).toBe(
      'You’re #31 · 1 win behind first place'
    );
    expect(view.getByText(/#31 of 31/)).toBeTruthy();
    click('Show leaders');
    expect(ranks()).toEqual(['#1', '#1', '#1']);
  } finally {
    view.unmount();
  }
});

test('a viewer missing from a capped list gets its scope without an inferred rank', () => {
  const view = mount('player-29', standings([...Array<number>(29).fill(2), 1]));
  try {
    expect(view.getByText(/first 25 of 31 players/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Find my place' })).toBeNull();
    expect(view.queryByText(/\bYou\b/)).toBeNull();
    expect(view.getByText(/#31 of 31/).textContent).toContain('owner');
  } finally {
    view.unmount();
  }
});
