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

function finished(
  orientation: 'white' | 'black',
  setup: string | null,
  position = blueWins()
) {
  return renderBoard(() => (
    <BattleshipBoard
      position={position}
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
  fireEvent.click(view.getByRole('button', { name: 'Review shots' }));
  const review = view.getByRole('dialog').textContent;
  expect(review).toContain('17 hits · 0 misses · 5 sunk');
  expect(review).toContain('0 hits · 16 misses · 0 sunk');
  expect(review).toContain(
    'Round 33 · Blue fleet · Single · G10 sank the Destroyer'
  );
});

function compareAt(view: ReturnType<typeof finished>, ...steps: string[]) {
  const click = (name: string) =>
    fireEvent.click(view.getByRole('button', { name }));
  for (const step of steps) click(step);
  click('Review shots');
  const text = view.getByRole('dialog').textContent;
  fireEvent.click(view.getByTestId('end-review-close'));
  return text;
}

test('the comparison cannot show a future shot when rewinding a completed game', () => {
  const view = finished('white', BLUE);
  const first = compareAt(view, 'First shot');
  expect(first).toContain('Round 1 · Blue fleet · Single · F2 hit');
  expect(first).toContain('1 hit · 0 misses · 0 sunk');
  expect(first).toContain('No shots fired');
  expect(first).not.toMatch(/Destroyer|G10|F4|Round 33/);
  const start = compareAt(view, 'Previous shot');
  expect(start).toContain('Before the first shot');
  expect(start?.match(/No shots fired/g)).toHaveLength(2);
  expect(start).not.toMatch(/Round |hit rate|F2|G10/);
  const final = compareAt(view, 'Final position');
  expect(final).toContain(
    'Round 33 · Blue fleet · Single · G10 sank the Destroyer'
  );
  expect(final).toContain('17 hits · 0 misses · 5 sunk');
});

function salvoVictory(opening: readonly string[] = []) {
  const actions: string[] = [];
  for (const targets of [
    ...opening,
    'f2+g2+h2+i2+j2',
    'a2+b2+c2+d2',
    'f4+g4+h4+i4+f6',
    'a4+b4+c4',
    'g6+h6+f8+g8+h8',
    'a6',
    'f10+g10+a1+a2+a3',
  ]) {
    const action = resolveBattleshipShot(
      encodeBattleshipPosition(actions, 'salvo'),
      'salvo/' + targets,
      FLEETS
    );
    if (!action) throw new Error('Refused salvo ' + targets);
    actions.push(action);
  }
  return encodeBattleshipPosition(actions, 'salvo');
}

test('a partial salvo compares just the resolved cells of the selected round', () => {
  const view = finished('black', null, salvoVictory());
  const early = compareAt(view, 'First shot', 'Next shot');
  expect(early).toContain('Round 1 · Blue fleet · Salvo · F2 hit · G2 hit');
  expect(early).toContain('2 hits · 0 misses · 0 sunk');
  expect(early).not.toMatch(/H2|J2|Carrier|Destroyer|A2|G10/);
  const sinking = compareAt(view, 'Next sinking');
  expect(sinking).toContain('J2 sank the Carrier');
  expect(sinking).toContain('5 hits · 0 misses · 1 sunk');
  const next = compareAt(view, 'Next shot');
  expect(next).toContain('Round 2 · Red fleet · Salvo · A2 miss');
  expect(next).not.toMatch(/B2|Destroyer/);
});

test('shot advice never suggests a target already covered by this salvo', () => {
  const position = salvoVictory(['e5+a10+f5+b10+c10', 'a10+b10+c10+d10+e10']);
  const view = finished('white', null, position);
  for (const name of ['First shot', 'Next shot', 'Analyze shot']) {
    fireEvent.click(view.getByRole('button', { name }));
  }
  const advice = view.getByText(/Relative density/).textContent;
  expect(advice).toContain('A10');
  expect(advice).toMatch(/Consider (E6|F6)\./);
  expect(advice).not.toMatch(/Consider (E5|F5)\./);
});

test('a finished game keeps replay steps ready and the comparison available', () => {
  const view = finished('white', BLUE);
  const button = (name: string) => view.getByRole('button', { name });
  const reviewShots = button('Review shots');
  for (const label of [
    'First shot',
    'Previous shot',
    'Next shot',
    'Final position',
  ]) {
    expect(
      button(label).compareDocumentPosition(reviewShots) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  }
  expect(button('Next shot')).toBeDisabled();
  fireEvent.click(button('First shot'));
  expect(button('Next shot')).toBeEnabled();
  fireEvent.click(button('Final position'));
  expect(button('Next shot')).toBeDisabled();
  expect(button('Previous shot')).toBeEnabled();
  expect(button('Review shots')).toBeEnabled();
});

test('the replay compares both hit rates without treating an unfired fleet as a miss', () => {
  const view = finished('white', BLUE);
  const advance = (name: string) =>
    fireEvent.click(view.getByRole('button', { name }));
  const rates = () => view.queryByText(/^Hit rate ·/)?.textContent;
  expect(rates()).toBe('Hit rate · Blue 100% · Red 0%');
  expect(view.queryByText(/shots per sinking/)).toBeNull();
  advance('First shot');
  expect(rates()).toBe('Hit rate · Blue 100% · Red no shots');
  advance('Previous shot');
  expect(rates()).toBe('Hit rate · Blue no shots · Red no shots');
  advance('Analyze shot');
  expect(view.getByText('Blue fleet · No shots fired')).toBeVisible();
  expect(view.getByText('Red fleet · No shots fired')).toBeVisible();
  advance('Final position');
  expect(view.getByText(/^Blue fleet · 100% accuracy/)).toHaveTextContent(
    'Shots 17 · Hits 17 · Misses 0 · Sunk 5 · 3.4 shots per sinking'
  );
  expect(view.getByText(/^Red fleet · 0% accuracy/)).toHaveTextContent(
    'Shots 16 · Hits 0 · Misses 16 · Sunk 0'
  );
  advance('Hide analysis');
  expect(rates()).toBe('Hit rate · Blue 100% · Red 0%');
});

test('shot analysis is opt-in, follows the replay cursor and can be hidden', () => {
  const view = finished('white', BLUE);
  const button = (name: string) => view.getByRole('button', { name });
  const analysis = () => view.queryByText(/Relative density/);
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

test('shot review hands keyboard focus to the next available control at each boundary', () => {
  const view = finished('white', null);
  const button = (name: string) => view.getByRole('button', { name });
  const activate = (name: string) => {
    const action = button(name);
    action.focus();
    fireEvent.click(action);
  };
  activate('First shot');
  expect(button('First shot')).toBeDisabled();
  expect(button('Next shot')).toHaveFocus();
  activate('Next shot');
  expect(button('Next shot')).toHaveFocus();
  activate('Previous shot');
  expect(button('Previous shot')).toHaveFocus();
  activate('Previous shot');
  expect(button('Previous shot')).toBeDisabled();
  expect(button('Next shot')).toHaveFocus();
  activate('Next sinking');
  expect(button('Next sinking')).toHaveFocus();
  activate('Final position');
  expect(button('Final position')).toBeDisabled();
  expect(button('Previous shot')).toHaveFocus();
  activate('Previous shot');
  activate('Next shot');
  expect(button('Next shot')).toBeDisabled();
  expect(button('Previous shot')).toHaveFocus();
  activate('Previous shot');
  activate('Next sinking');
  expect(button('Next sinking')).toBeDisabled();
  expect(button('Analyze shot')).toHaveFocus();
});
