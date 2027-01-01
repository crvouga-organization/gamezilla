import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  renderStory,
  STORY_GAME,
  storyArgs,
} from '@product/game-matchmaking-client/matchmaking-screen-view.example';
import {
  FLEET_START,
  MATCH_GAMES,
} from '@product/game-matchmaking-client/multiplayer-match-games.example';
import type { StorySetup } from '@product/game-matchmaking-client/story-setup.example';
import { FLEET_STORY } from '@product/game-session-client/game-session-setup-board.example';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function mountFleet(setup: StorySetup, online = true) {
  const time = createHarnessClock();
  const story = renderStory({ setup, shown: 0 });
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 359, height: 780 }}>
        {story({
          ...storyArgs(),
          title: FLEET_STORY.title,
          goal: FLEET_STORY.goal,
          stage: 'setup',
          game: { ...STORY_GAME, leave: 'abort', flip: null, moves: null },
          online,
        })}
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return view.container;
}

test('the live fixture only accepts a destroyer on two adjacent, open squares', () => {
  const setup = MATCH_GAMES.forPosition(FLEET_START).setup;
  expect(setup?.accept('f5 g5')).toBe('f5 g5');
  expect(setup?.accept('j9 j10')).toBe('j9 j10');
  for (const invalid of [
    '',
    'f5',
    'a1 b2',
    'a2 b2',
    'j1 k1',
    'a0 a1',
    'a1 b1 c1',
  ]) {
    expect(setup?.accept(invalid)).toBeNull();
  }
});

test('private setup shows a single fleet and allows the final ship to be turned, placed and confirmed', () => {
  const root = mountFleet('choosing');
  const grid = screen.getByTestId('multiplayer-setup-grid');
  expect(grid).toHaveAttribute('data-battleship-surface', 'fleet');
  expect(grid.querySelectorAll('[data-cell]')).toHaveLength(100);
  expect(grid.querySelectorAll('[data-ship-class]')).toHaveLength(4);
  expect(root).not.toHaveTextContent('Connect Four');
  expect(screen.getByLabelText('B2: Carrier')).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  const ready = screen.getByTestId('multiplayer-setup-choose');
  expect(ready).toBeDisabled();
  expect(ready).toHaveAccessibleDescription(
    'Finish your setup or choose Shuffle first.'
  );
  expect(screen.getByTestId('multiplayer-setup-random')).not.toHaveAttribute(
    'aria-describedby'
  );
  const corner = screen.getByLabelText('J1: open water');
  expect(corner).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByTestId('multiplayer-setup-ship-destroyer'));
  flush();
  expect(corner).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(corner);
  flush();
  expect(screen.getByLabelText('J2: Destroyer')).toBeVisible();
  expect(ready).toBeEnabled();
  expect(ready).not.toHaveAttribute('aria-describedby');
  fireEvent.click(ready);
  flush();
  expect(
    screen.getByTestId('multiplayer-setup-readiness-white')
  ).toHaveTextContent(/^Ready$/);
  expect(screen.queryByTestId('multiplayer-setup-random')).toBeNull();
});

test('an offline draft stays visible and cannot be changed', () => {
  mountFleet('choosing', false);
  expect(screen.getByLabelText('B2: Carrier')).toBeVisible();
  expect(screen.getByLabelText('A1: open water')).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  for (const id of ['multiplayer-setup-random', 'multiplayer-setup-choose']) {
    const control = screen.getByTestId(id);
    expect(control).toBeDisabled();
    expect(control).toHaveAccessibleDescription(
      'Reconnect to change or confirm your setup.'
    );
  }
});

test('spectators see only public readiness and empty water, with no private controls', () => {
  const root = mountFleet('watching');
  expect(screen.getAllByLabelText(/open water/)).toHaveLength(100);
  expect(root.querySelector('[data-ship-class]')).toBeNull();
  expect(root.querySelector('[data-cell][aria-disabled="false"]')).toBeNull();
  expect(screen.queryByTestId('multiplayer-setup')).toBeNull();
  expect(screen.queryByTestId('multiplayer-setup-choose')).toBeNull();
  expect(screen.queryByTestId('multiplayer-setup-random')).toBeNull();
  expect(screen.queryByText('You')).toBeNull();
});
