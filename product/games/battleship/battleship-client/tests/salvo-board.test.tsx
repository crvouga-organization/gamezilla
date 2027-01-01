import { expect, test } from 'bun:test';
import { BattleshipBoard } from '@product/battleship-client/battleship-board';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { byTestId, renderBoard } from './render';

const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

function salvoBoard(position = encodeBattleshipPosition([], 'salvo')) {
  const [pos, setPos] = createSignal(position);
  const actions: string[] = [];
  renderBoard(() => (
    <BattleshipBoard
      position={pos()}
      orientation="white"
      interactive
      sound={false}
      syncKey={0}
      setup={FLEET}
      hand={null}
      committed={[]}
      commitment={null}
      testId="board"
      onAction={(action) => actions.push(action)}
    />
  ));
  return { actions, setPos };
}

test('stages numbered salvo targets, supports unstaging and clear, and fires atomic volley', () => {
  const { actions } = salvoBoard();
  const target = (cell: string) => byTestId(`board-target-${cell}`);
  const fireButton = () => byTestId('board-salvo-fire');
  const clearButton = () => byTestId('board-salvo-clear');

  expect(byTestId('board-salvo-status').textContent).toContain('5 targets');
  expect(fireButton().hasAttribute('disabled')).toBe(true);

  fireEvent.click(target('a1'));
  fireEvent.click(target('c3'));
  expect(target('a1').textContent).toBe('1');
  expect(target('c3').textContent).toBe('2');
  expect(byTestId('board-salvo-status').textContent).toContain(
    '2 of 5 targets armed'
  );

  fireEvent.click(target('a1'));
  expect(target('a1').textContent).toBe('');
  expect(target('c3').textContent).toBe('1');

  fireEvent.click(clearButton());
  expect(target('c3').textContent).toBe('');

  for (const cell of ['f2', 'g2', 'h2', 'i2', 'j2']) {
    fireEvent.click(target(cell));
  }
  expect(byTestId('board-salvo-status').textContent).toContain('Ready to fire');
  expect(fireButton().hasAttribute('disabled')).toBe(false);

  fireEvent.click(fireButton());
  expect(actions).toEqual(['salvo/f2+g2+h2+i2+j2']);
});

test('the salvo description follows corrections in the order actually fired', () => {
  const { actions } = salvoBoard();
  const tap = (cell: string) =>
    fireEvent.click(byTestId(`board-target-${cell}`));
  const status = byTestId('board-salvo-status');
  const fire = byTestId('board-salvo-fire');
  const clear = byTestId('board-salvo-clear');
  const coordinates = () => status.textContent?.match(/\b[A-Z]\d+\b/g) ?? [];
  expect(status.id).toBeTruthy();
  expect(fire.getAttribute('aria-describedby')).toBe(status.id);
  expect(clear.getAttribute('aria-describedby')).toBe(status.id);
  tap('c4');
  tap('j10');
  expect(coordinates()).toEqual(['C4', 'J10']);
  fireEvent.click(clear);
  expect(coordinates()).toEqual([]);

  for (const cell of ['j10', 'c3', 'f6', 'h8', 'a1']) tap(cell);
  tap('c3');
  expect(coordinates()).toEqual(['J10', 'F6', 'H8', 'A1']);
  expect(status.textContent).toContain('Select 1 more.');
  tap('d4');
  tap('b7');
  const announced = coordinates();
  expect(announced).toEqual(['J10', 'F6', 'H8', 'A1', 'D4']);
  fireEvent.click(fire);
  expect(actions).toEqual([`salvo/${announced.join('+').toLowerCase()}`]);
  expect(coordinates()).toEqual(announced);
});

test('a press past the last salvo target says why nothing was added, until the targets change', () => {
  salvoBoard();
  const target = (cell: string) => byTestId(`board-target-${cell}`);
  const refusal = () =>
    document.querySelector('[data-testid="board-salvo-refusal"]');
  for (const cell of ['f2', 'g2', 'h2', 'i2', 'j2'])
    fireEvent.click(target(cell));
  expect(refusal()).toBeNull();
  fireEvent.click(target('a1'));
  expect(target('a1').textContent).toBe('');
  expect(refusal()?.textContent).toBe(
    'All 5 targets are armed. Tap one to free it first.'
  );
  expect(refusal()?.getAttribute('role')).toBe('status');
  fireEvent.click(target('f2'));
  expect(refusal()).toBeNull();
});

// regression: battleship-salvo-fire-under-own-fleet
test('salvo controls sit with the targeting board, not under the own fleet', () => {
  salvoBoard();
  const controls = byTestId('board-salvo-controls');
  const panel = controls.closest('[data-panel]');
  expect(panel?.getAttribute('data-panel')).toBe('target');
  expect(panel?.contains(byTestId('board-salvo-fire'))).toBe(true);
  expect(controls.querySelector('[data-battleship-rounds]')).toBe(
    byTestId('board-salvo-status')
  );
});
