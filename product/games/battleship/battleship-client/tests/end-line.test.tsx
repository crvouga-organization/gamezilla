import { afterEach, expect, test } from 'bun:test';
import type { GameSetups } from '@platform/turn-game-shared/game-rules';
import { BattleshipBoard } from '@product/battleship-client/battleship-board';
import { battleshipFrame } from '@product/battleship-client/battleship-frame';
import { statusText } from '@product/battleship-client/battleship-status';
import {
  encodeBattleshipPosition,
  readBattleshipPosition,
} from '@product/battleship-shared/battleship-position';
import { resolveBattleshipShot } from '@product/battleship-shared/battleship-rules';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderBoard } from './render';

afterEach(cleanup);

const BLUE =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';
const RED =
  'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h';
const FLEETS: GameSetups = { white: BLUE, black: RED };
const RED_CELLS = 'f2 g2 h2 i2 j2 f4 g4 h4 i4 f6 g6 h6 f8 g8 h8 f10 g10'.split(
  ' '
);
const RED_MISSES = 'a2 b2 c2 d2 e2 f2 g2 h2 i2 j2 a4 b4 c4 d4 e4 f4'.split(' ');

function blueWins(): string {
  const actions: string[] = [];
  RED_CELLS.forEach((cell, i) => {
    for (const shot of [cell, RED_MISSES[i]]) {
      if (shot === undefined) continue;
      const action = resolveBattleshipShot(
        encodeBattleshipPosition(actions),
        shot,
        FLEETS
      );
      if (action === null) throw new Error(`Refused ${shot}`);
      actions.push(action);
    }
  });
  return encodeBattleshipPosition(actions);
}

function finished(orientation: 'white' | 'black', setup: string | null) {
  return renderBoard(() => (
    <BattleshipBoard
      position={blueWins()}
      orientation={orientation}
      interactive={false}
      sound={false}
      syncKey={0}
      setup={setup}
      hand={null}
      committed={[]}
      commitment={null}
      testId="end"
      onAction={() => undefined}
    />
  ));
}

// regression: battleship-loser-told-as-onlooker
test('the end of the game is said to the winner, the loser and a watcher', () => {
  const position = readBattleshipPosition(blueWins());
  if (position === null) throw new Error('Unreadable position');
  expect(statusText(position, 'white')).toContain(
    'You sank the whole fleet. You win.'
  );
  expect(statusText(position, 'black')).toContain(
    'Blue fleet sank your whole fleet.'
  );
  expect(statusText(position, null)).toContain(
    'Blue fleet sank the whole fleet.'
  );
  const loser = finished('black', RED).container.textContent;
  expect(loser).not.toContain('destroyed');
  expect(loser).not.toContain('Red fleet destroyed');
});

test('the seat counts identify the final fleets while the board reviews an earlier shot', () => {
  const position = blueWins();
  expect(battleshipFrame.seats.stat(position, 'white')).toEqual({
    label: 'Final ships',
    value: '5',
  });
  expect(battleshipFrame.seats.stat(position, 'black')).toEqual({
    label: 'Final ships',
    value: '0',
  });
});

test('the finished board compares both fleets from the public record alone', () => {
  const view = finished('white', null);
  fireEvent.click(view.getByRole('button', { name: 'Compare shots' }));
  const review = view.getByRole('dialog').textContent;
  expect(review).toContain('17 hits · 0 misses · 5 sunk');
  expect(review).toContain('0 hits · 16 misses · 0 sunk');
  expect(review).toContain(
    'Round 33 · Blue fleet · Single · G10 sank the Destroyer'
  );
});

// regression: battleship-boards-shrink-when-the-game-ends
test('a finished game keeps one row under the boards until someone replays the shots', () => {
  const view = finished('white', BLUE);
  const button = (name: string) => view.getByRole('button', { name });
  const comparison = button('Compare shots');
  expect(view.queryByRole('button', { name: 'First shot' })).toBeNull();
  expect(view.queryByText(/^Shot 33 of 33/)).toBeNull();
  fireEvent.click(button('Replay shots'));
  flush();
  expect(view.queryByRole('button', { name: 'Replay shots' })).toBeNull();
  expect(button('First shot')).toHaveFocus();
  for (const label of [
    'First shot',
    'Previous shot',
    'Next shot',
    'Final position',
  ]) {
    expect(
      button(label).compareDocumentPosition(comparison) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  }
  expect(button('Next shot')).toBeDisabled();
  fireEvent.click(button('First shot'));
  expect(button('Next shot')).toBeEnabled();
  fireEvent.click(button('Final position'));
  expect(button('Next shot')).toBeDisabled();
  expect(button('Previous shot')).toBeEnabled();
  expect(button('Compare shots')).toBeEnabled();
});

test('shot analysis is opt-in, follows the replay cursor and can be hidden', () => {
  const view = finished('white', BLUE);
  const button = (name: string) => view.getByRole('button', { name });
  const analysis = () => view.queryByText(/Relative density/);
  fireEvent.click(button('Replay shots'));
  expect(analysis()).toBeNull();
  expect(button('Analyze shot')).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(button('Analyze shot'));
  expect(analysis()?.textContent).toContain('G10 · Relative density');
  expect(button('Hide analysis')).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(button('First shot'));
  expect(analysis()?.textContent).toContain('F2 · Relative density');
  fireEvent.click(button('Hide analysis'));
  expect(analysis()).toBeNull();
  expect(view.getByText(/^Shot 1 of 33/)).toBeVisible();
  expect(button('Analyze shot')).toHaveAttribute('aria-expanded', 'false');
});
