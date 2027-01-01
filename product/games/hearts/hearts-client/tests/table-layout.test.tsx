import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { expectMatchingPlayingCards } from '@product/game-ui-client/testing';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { heartsFrame } from '@product/hearts-client/hearts-frame';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';
import { byTestId, renderBoard } from './render';

afterEach(cleanup);

const HAND = '2C3C4C5C6C2H3H4H5H6H7H8H9H';

function board(overrides: Partial<GameBoardProps> = {}) {
  const initialState: GameBoardProps = {
    position: heartsRules.initial(),
    orientation: 'white',
    interactive: true,
    sound: false,
    syncKey: 0,
    setup: null,
    hand: HAND,
    committed: [],
    commitment: null,
    testId: 'hearts',
    onAction: () => undefined,
  };
  const state = mergeProps(initialState, overrides);
  return renderBoard(() => (
    <HeartsBoard
      onBrowse={state.onBrowse}
      simulation={state.simulation}
      position={state.position}
      lastAction={state.lastAction}
      orientation={state.orientation}
      seats={state.seats}
      interactive={state.interactive}
      sound={state.sound}
      syncKey={state.syncKey}
      onAction={state.onAction}
      testId={state.testId}
      setup={state.setup}
      hand={state.hand}
      committed={state.committed}
      commitment={state.commitment}
      drawToAnswer={state.drawToAnswer}
      arrival={state.arrival}
      suggested={state.suggested}
    />
  ));
}

test('a rotated private hand names the same pass recipient on the table and action', () => {
  board({
    orientation: 'red',
    seats: [
      { side: 'red', name: 'Mei' },
      { side: 'blue', name: 'Zoë Martin' },
    ],
  });
  expect(byTestId('hearts-seat-red')).toHaveAttribute(
    'aria-label',
    'North (you)'
  );
  expect(byTestId('hearts-seat-blue')).toHaveAttribute('data-position', 'left');
  expect(byTestId('hearts-seat-blue')).toHaveAttribute(
    'aria-label',
    'Zoë Martin'
  );
  expect(byTestId('hearts-center').textContent).toContain('Zoë Martin');
  for (const card of ['2C', '3C', '4C'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  expect(byTestId('hearts-pass').textContent).toContain('Zoë Martin');
});

// regression: hearts-seat-facts-shown-twice
test("the list of players says each seat's score; the table says its cards too", () => {
  const position = heartsRules.initial();
  expect(heartsFrame.seats.stat(position, 'black')).toEqual({
    label: 'Score',
    value: '0',
  });
  expect(heartsFrame.seats.facts(position, 'black', [])).toEqual([]);
  expect(heartsFrame.seats.facts(position, 'white', ['white'])).toEqual([]);
  board();
  const west = byTestId('hearts-seat-black').textContent ?? '';
  expect(west).toContain('13 cards');
  expect(west).toContain('Score 0');
  expect(west).toContain('Choosing');
});

// regression: hearts-turn-line-shown-twice
test('the table keeps its sentence for a listener and leaves the eye to the turn line', () => {
  board();
  const center = byTestId('hearts-center');
  expect(center.textContent).toContain(
    'Pass three cards to the left, to West.'
  );
  expect(center.getAttribute('aria-live')).toBe('polite');
  expect(center.getAttribute('data-spoken-only')).toBe('true');
  cleanup();
  board({ hand: null });
  expect(byTestId('hearts-center').getAttribute('data-spoken-only')).toBe(
    'false'
  );
});

// regression: hearts-pass-pending-unlabelled
test('a pass being sent keeps its words beside the spinner', () => {
  board();
  for (const card of ['2C', '3C', '4C'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  fireEvent.click(byTestId('hearts-pass'));
  const pass = byTestId('hearts-pass');
  expect(pass.getAttribute('aria-busy')).toBe('true');
  expect(pass.textContent).toContain('Passing your cards…');
});

// regression: hearts-table-tall-while-passing
test('while cards are passed the seats hold no room for a played card', () => {
  board();
  expect(byTestId('hearts-seat-black').getAttribute('data-trick')).toBe(
    'false'
  );
});

// regression: hearts-pass-status-contradicts
test('a pass on its way locks the hand and the line never asks to choose again', () => {
  board();
  expect(byTestId('hearts-center').textContent).not.toContain('Choose');
  for (const card of ['2C', '3C', '4C'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  fireEvent.click(byTestId('hearts-pass'));
  for (const card of ['2C', '3C', '4C']) {
    expect(byTestId(`hearts-card-${card}`).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(byTestId(`hearts-card-${card}`).getAttribute('aria-disabled')).toBe(
      'true'
    );
  }
  expect(byTestId('hearts-card-5C').getAttribute('aria-disabled')).toBe('true');
  expect(byTestId('hearts-center').textContent).not.toContain('Choose');
});

// regression: hearts-hand-greyed-while-passing
test('a pass on its way keeps the hand at full contrast; only a refused card dims', () => {
  board();
  for (const card of ['2C', '3C', '4C'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  fireEvent.click(byTestId('hearts-pass'));
  expect(byTestId('hearts-card-5C').getAttribute('aria-disabled')).toBe('true');
  expect(byTestId('hearts-card-5C').getAttribute('data-refused')).toBe('false');
});

// regression: hearts-phone-hand-slivers
// regression: hearts-phone-hand-overlapping-rows
test('thirteen cards sit in two rows, every corner in view, each named by its suit', () => {
  board();
  const hand = byTestId('hearts-hand');
  expect(hand.getAttribute('data-crowded')).toBe('true');
  expect(hand.style.getPropertyValue('--hand-span')).toBe('6');
  const cards = [...hand.querySelectorAll('button')];
  expect(cards).toHaveLength(13);
  expect(cards.every((card) => card.parentElement === hand)).toBe(true);
  expect(
    cards.map((card) => card.style.getPropertyValue('--hand-row'))
  ).toEqual(['0', '0', '0', '0', '0', '0', '0', '1', '1', '1', '1', '1', '1']);
  expect(byTestId('hearts-card-2H').textContent).toContain('hearts');
  expect(byTestId('hearts-card-2H').textContent).toContain('♥');
});

// regression: hearts-pass-pending-primary
test('the count chosen sits beside the Pass button, which goes quiet once sent', () => {
  board();
  const action = () => byTestId('hearts-pass');
  expect(action().textContent).toContain('Pass to West');
  expect(action().parentElement?.textContent).toContain('0 of 3 chosen');
  for (const card of ['2C', '3C', '4C'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  expect(action().parentElement?.textContent).toContain('3 of 3 chosen');
  expect(action().getAttribute('data-variant')).toBe('solid');
  fireEvent.click(action());
  expect(action().getAttribute('data-variant')).toBe('ghost');
  expect(action().getAttribute('aria-busy')).toBe('true');
});

// regression: hearts-pass-centre-empty
test('the middle of the table shows where the pass goes and the cards chosen', () => {
  board();
  const table = byTestId('hearts');
  expect(table.textContent).toContain('Passing to West, on your left');
  fireEvent.click(byTestId('hearts-card-2C'));
  const placed = table.querySelectorAll('[data-filled="true"]');
  expect(placed).toHaveLength(1);
  expect(placed[0]?.textContent).toContain('♣');
});

test('the turn line alone says where this deal passes, with no table of deals over the board', () => {
  const position = heartsRules.initial();
  expect(heartsFrame.outline).toBeUndefined();
  expect(heartsFrame.turnStatus(position, 'white', [], () => null)).toBe(
    'Passing to the left'
  );
});

// regression: hearts-story-pass-already-sent
test('the pass-three-cards story stops before passing; another story sends the pass', () => {
  const stories = readFileSync(
    join(import.meta.dirname, '../src/hearts-board.stories.tsx'),
    'utf8'
  );
  const story = (name: string): string => {
    const start = stories.indexOf(`export const ${name}: Story = {`);
    if (start < 0) throw new Error(`no story ${name}`);
    return stories.slice(start, stories.indexOf('\n};\n', start));
  };
  const ready = story('PassThreeCards');
  expect(ready).toContain('chooseThree(canvasElement)');
  expect(ready).not.toContain('userEvent.click');
  expect(ready).toContain("toHaveAttribute('data-variant', 'solid')");
  expect(ready).toContain('not.toHaveBeenCalled()');
  const sending = story('PassSending');
  expect(sending).toContain("findByTestId('game-session-board-pass')");
  expect(sending).toContain('toHaveBeenCalledWith(writeCards(PASSED))');
});

test('the table and cards tile print the same deck on the same felt', () => {
  board({ hand: '2C3DQS5H' });
  const table = byTestId('hearts');
  expectMatchingPlayingCards(table, renderBoard);
});
