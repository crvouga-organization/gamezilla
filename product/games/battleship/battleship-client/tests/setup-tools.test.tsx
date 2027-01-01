import { expect, test } from 'bun:test';
import { BattleshipSetupBoard } from '@product/battleship-client/battleship-setup-board';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

function setupBoard(initial = '') {
  const [setup, setSetup] = createSignal(initial);
  const view = renderBoard(() => (
    <BattleshipSetupBoard
      setup={setup()}
      side="white"
      locked={false}
      testId="setup"
      onChange={setSetup}
    />
  ));
  const tool = (name: string) => view.getByRole('button', { name });
  const press = (element: HTMLElement) => {
    fireEvent.click(element);
    flush();
  };
  return { setup, view, tool, press };
}
const cell = (id: string) => byTestId(`setup-cell-${id}`);

test('Rotate ship turns the ship about to be placed, and has nothing to turn once the fleet is down', () => {
  const board = setupBoard();
  const rotate = byTestId('setup-rotate');
  expect(rotate.textContent).toBe('Rotate ship');
  expect(byTestId('setup-guidance').textContent).toContain('across');
  board.press(rotate);
  expect(byTestId('setup-guidance').textContent).toContain('down');
  board.press(cell('b2'));
  expect(board.setup()).toBe('fleet:carrier@b2v');
  board.press(board.tool('More tools'));
  board.press(board.tool('Perimeter fleet'));
  expect(byTestId('setup-progress').textContent).toBe('All five ships placed.');
  expect(byTestId('setup-rotate')).toBeDisabled();
});

test('Undo takes back one change at a time, whatever made it', () => {
  const board = setupBoard();
  expect(board.tool('Undo')).toBeDisabled();
  board.press(cell('a1'));
  board.press(cell('a3'));
  expect(board.setup()).toBe('fleet:carrier@a1h;battleship@a3h');
  board.press(board.tool('Clear fleet'));
  expect(board.setup()).toBe('');
  board.press(board.tool('Undo'));
  expect(board.setup()).toBe('fleet:carrier@a1h;battleship@a3h');
  board.press(board.tool('Undo'));
  expect(board.setup()).toBe('fleet:carrier@a1h');
  board.press(board.tool('Undo'));
  expect(board.setup()).toBe('');
  expect(board.tool('Undo')).toBeDisabled();
});

test('without device storage, More tools offers layouts and reflections but no save or load', () => {
  const board = setupBoard('fleet:carrier@a1h');
  const more = board.tool('More tools');
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(board.view.queryByRole('button', { name: 'Mirror sideways' })).toBe(
    null
  );
  board.press(more);
  expect(board.tool('Fewer tools').getAttribute('aria-expanded')).toBe('true');
  board.press(board.tool('Mirror sideways'));
  expect(board.setup()).toBe('fleet:carrier@f1h');
  board.press(board.tool('Flip upside down'));
  expect(board.setup()).toBe('fleet:carrier@f10h');
  board.press(board.tool('Perimeter fleet'));
  expect(byTestId('setup-progress').textContent).toBe('All five ships placed.');
  for (const name of ['Save fleet', 'Load fleet', 'Saved'])
    expect(board.view.queryByRole('button', { name })).toBeNull();
});
