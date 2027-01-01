import { afterEach, expect, test } from 'bun:test';
import { NumberlinkPlayer } from '@product/numberlink-client/numberlink-player';
import { DENSE_NUMBERLINK } from '@product/numberlink-client/numberlink-player.example';
import { parseNumberlinkAction } from '@product/numberlink-shared/numberlink-action';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { playerFixture, renderNumberlink } from './numberlink-client-fixture';

afterEach(cleanup);

function dense() {
  const definition = JSON.stringify(DENSE_NUMBERLINK);
  const [state, setState] = createSignal('{"paths":[]}');
  const sent: string[] = [];
  const view = renderNumberlink(() => (
    <NumberlinkPlayer
      definition={definition}
      state={state()}
      disabled={false}
      onAction={(action) => {
        const next = numberlinkPuzzlePacks.rules.apply(
          definition,
          state(),
          action
        );
        if (!next.accepted) throw new Error('Tap route was refused');
        sent.push(action);
        setState(next.state);
      }}
    />
  ));
  const cell = (i: number) => view.getByTestId(`numberlink-board-cell-${i}`);
  const button = (name: string) => view.getByRole('button', { name });
  const tap = (target: number | string) => {
    fireEvent.click(
      typeof target === 'number' ? cell(target) : button(target),
      { detail: 1 }
    );
    flush();
  };
  tap('Enlarge board to draw with taps');
  return { cell, button, tap, view, sent, state };
}

test('an enlarged snapshot can be traced, backed up and cancelled without changing the saved path', () => {
  const { tap, button, view, sent, state } = dense();
  const original = state();
  tap(200);
  expect(button('Finish path')).toBeDisabled();
  tap(201);
  tap(202);
  expect(view.getByText('Pair 11 · C11')).toBeVisible();
  tap(201);
  expect(view.getByText('Pair 11 · B11')).toBeVisible();
  tap('Cancel path');
  expect(sent).toEqual([]);
  expect(state()).toBe(original);
  tap('Show whole board');
  expect(view.getByTestId('numberlink-board')).toHaveAttribute(
    'data-tracing',
    'true'
  );
});

test('enlarged taps can save from either edge and commit only the intended row', () => {
  const { tap, cell, sent } = dense();
  for (const i of [180, 181, 182]) tap(i);
  tap('Finish path');
  expect(sent).toHaveLength(1);
  expect(parseNumberlinkAction(sent[0] ?? '')?.pairId).toBe('row-9');
  for (let i = 399; i >= 380; i--) tap(i);
  if (sent.length === 1) tap('Finish path');
  expect(sent).toHaveLength(2);
  expect(parseNumberlinkAction(sent[1] ?? '')?.cells).toEqual(
    Array.from({ length: 20 }, (_, i) => ({ x: 19 - i, y: 19 }))
  );
  expect(cell(399)).toHaveAttribute('data-connected', 'true');
  expect(cell(379)).toHaveAttribute('data-connected', 'false');
});

test('ordinary Numberlink boards continue to open directly in drag mode', () => {
  const { view } = playerFixture();
  expect(
    view.queryByRole('button', { name: 'Enlarge board to draw with taps' })
  ).toBeNull();
  expect(view.getByTestId('numberlink-board')).toHaveAttribute(
    'data-tracing',
    'true'
  );
});

test('fitting an unfinished path pauses drawing and resumes at the same tip', () => {
  const { tap, view, cell, sent } = dense();
  const board = view.getByTestId('numberlink-board');
  const instructions = () =>
    document.getElementById(board.getAttribute('aria-describedby') ?? '')
      ?.textContent;
  expect(instructions()).toContain('Tap a number to start');
  expect(instructions()).not.toContain('clear its pipe');
  tap(200);
  tap(201);
  tap('Show whole board');
  expect(instructions()).toContain('Path paused');
  expect(view.getByText('Pair 11 paused at B11')).toBeVisible();
  fireEvent.keyDown(cell(201), { key: 'ArrowRight' });
  fireEvent.keyDown(cell(202), { key: 'Delete' });
  flush();
  expect(sent).toEqual([]);
  tap(399);
  expect(view.getByText('Pair 11 · B11')).toBeVisible();
  tap(202);
  tap('Show whole board');
  tap('Resume path');
  expect(view.getByText('Pair 11 · C11')).toBeVisible();
  tap('Show whole board');
  tap('Finish path');
  expect(sent).toHaveLength(1);
  expect(parseNumberlinkAction(sent[0] ?? '')?.cells).toEqual([
    { x: 0, y: 10 },
    { x: 1, y: 10 },
    { x: 2, y: 10 },
  ]);
  expect(instructions()).toContain('Drag to trace');
  expect(board).toHaveAttribute('data-tracing', 'true');
});
