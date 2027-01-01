import { afterEach, expect, test } from 'bun:test';
import { NumberlinkReview } from '@product/numberlink-client/numberlink-replay';
import { parseNumberlinkAction } from '@product/numberlink-shared/numberlink-action';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  pointerOn,
  renderNumberlink,
  stubBoardGeometry,
} from './numberlink-client-fixture';

afterEach(cleanup);

async function check(width = 3, readOnly = false) {
  const definition =
    width === 3
      ? 'NL1:A1A/B1B/3;holes=C3'
      : 'NL1:A8A/B8B/10;holes=C3,D3,E3,F3,G3,H3,I3,J3';
  const paths = ['A', 'B'].map((pairId, y) => ({
    pairId,
    cells: Array.from({ length: width }, (_, x) => ({ x, y })),
  }));
  const original = JSON.stringify({ paths });
  const actions: string[] = [];
  const view = renderNumberlink(() => (
    <NumberlinkReview
      definition={definition}
      state={original}
      disabled={false}
      readOnly={readOnly}
      onAction={(action) => actions.push(action)}
    />
  ));
  const button = (name: string) => view.getByRole('button', { name });
  const cell = (index: number) =>
    view.getByTestId(`numberlink-board-cell-${index}`);
  const tap = (target: string | number) => {
    fireEvent.click(
      typeof target === 'number' ? cell(target) : button(target),
      { detail: 1 }
    );
    flush();
  };
  tap('Check paths');
  await view.findByText(/2 gaps left. A3 is empty/);
  const confirm = () => {
    expect(actions).toEqual([]);
    tap('Use this path');
    expect(actions).toHaveLength(1);
    const submitted = actions[0] ?? '';
    expect(parseNumberlinkAction(submitted)?.pairId).toBe('B');
    const rules = numberlinkPuzzlePacks.rules;
    const result = rules.apply(definition, original, submitted);
    expect(result.accepted && rules.complete(definition, result.state)).toBe(
      true
    );
    expect(view.queryByRole('dialog')).toBeNull();
  };
  return { view, actions, button, cell, tap, confirm };
}

test('a keyboard redraw keeps the highlighted gap and the fixed path until the player chooses to apply', async () => {
  const { view, button, cell, tap, actions, confirm } = await check();
  expect(cell(6)).toHaveAttribute('aria-current', 'true');
  tap('Redraw path 2');
  expect(document.activeElement).toBe(cell(3));
  expect(cell(6)).toHaveAttribute('aria-current', 'true');
  expect(cell(0)).toHaveAttribute('data-connected', 'true');
  expect(cell(3)).toHaveAttribute('data-connected', 'false');
  const activate = (index: number) =>
    fireEvent.click(cell(index), { detail: 0 });
  const trace = (index: number, key: string) =>
    fireEvent.keyDown(cell(index), { key });
  activate(3);
  trace(3, 'ArrowRight');
  trace(4, 'ArrowRight');
  activate(5);
  expect(view.getByRole('status').textContent).toContain('2 gaps left');
  expect(view.queryByRole('button', { name: 'Use this path' })).toBeNull();
  tap('Cancel');
  expect(document.activeElement).toBe(button('Redraw path 2'));
  expect(cell(3)).toHaveAttribute('data-connected', 'true');
  expect(actions).toEqual([]);
  tap('Redraw path 2');
  activate(3);
  trace(3, 'ArrowDown');
  trace(6, 'ArrowRight');
  trace(7, 'ArrowUp');
  trace(4, 'ArrowRight');
  activate(5);
  expect(view.getByRole('status').textContent).toContain(
    'Every space is filled'
  );
  expect(cell(6)).not.toHaveAttribute('aria-current');
  confirm();
});

test('cancelling a complete touch redraw leaves the checked paths available', async () => {
  const { view, cell, tap, actions } = await check();
  tap('Redraw path 2');
  const board = view.getByTestId('numberlink-board');
  stubBoardGeometry(board, 150);
  const draw = pointerOn(board);
  draw('pointerdown', 25, 75);
  for (const [x, y] of [
    [25, 125],
    [75, 125],
    [75, 75],
    [125, 75],
  ] as const)
    draw('pointermove', x, y);
  draw('pointerup', 125, 75);
  expect(view.getByRole('button', { name: 'Use this path' })).toBeEnabled();
  tap('Cancel');
  expect(cell(6)).toHaveAttribute('aria-current', 'true');
  expect(cell(3)).toHaveAttribute('data-connected', 'true');
  fireEvent.click(view.getByTestId('numberlink-review-close'));
  expect(actions).toEqual([]);
});

test('zooming, pausing and cancelling a tap trace does not apply it to the checked board', async () => {
  const { view, tap, actions, confirm } = await check(10);
  tap('Redraw path 2');
  tap('Enlarge board to draw with taps');
  tap(10);
  tap(20);
  tap('Show whole board');
  expect(view.getByText('Pair 2 paused at A3')).toBeVisible();
  tap('Resume path');
  tap('Cancel path');
  expect(actions).toEqual([]);
  for (const i of [10, 20, 21, 11, 12, 13, 14, 15, 16, 17, 18, 19]) tap(i);
  if (view.queryByRole('button', { name: 'Finish path' })) tap('Finish path');
  confirm();
});

test('spectators can inspect the exact gap without any editing control', async () => {
  const { view, cell, actions } = await check(3, true);
  expect(cell(6)).toHaveAttribute('aria-current', 'true');
  expect(view.queryByRole('button', { name: 'Redraw path 2' })).toBeNull();
  expect(actions).toEqual([]);
});
