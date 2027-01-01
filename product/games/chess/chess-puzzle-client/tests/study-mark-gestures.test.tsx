import { expect, test } from 'bun:test';
import {
  type ChessBoardLayer,
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import { flush } from 'solid-js';
import { controls, session } from './study-view';

type Study = ReturnType<typeof controls>;
const boardId = 'chess-study-board';

function layer(run: Study, name: ChessBoardLayer) {
  const id = chessBoardLayerTestId(boardId, name);
  return parseChessBoardPaint(run.view.queryByTestId(id)?.textContent ?? null);
}

function drawing(run: Study) {
  const board = run.view.getByTestId(boardId);
  const cell = 40;
  board.getBoundingClientRect = () => new DOMRect(0, 0, 8 * cell, 8 * cell);
  board.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
  function pointer(type: string, square: string, buttons: number) {
    board.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: 'mouse',
        bubbles: true,
        cancelable: true,
        button: type === 'pointermove' ? -1 : 2,
        buttons,
        clientX: (square.charCodeAt(0) - 'a'.charCodeAt(0) + 0.5) * cell,
        clientY: (8.5 - Number(square[1])) * cell,
      })
    );
    flush();
  }
  return (
    from: string,
    to = from,
    end: 'pointerup' | 'pointercancel' = 'pointerup'
  ) => {
    pointer('pointerdown', from, 2);
    if (from !== to) pointer('pointermove', to, 2);
    pointer(end, to, 0);
  };
}

function marked(run: Study) {
  expect(layer(run, 'squares')).toContain('highlight:ring@d5');
  expect(layer(run, 'shapes')).toEqual([]);
  expect(layer(run, 'arrows')).toEqual(['arrow:primary@b1-c3']);
}

test('right-click and drag save markings on a move and repeat gestures remove them after reopening', async () => {
  const run = controls();
  try {
    await run.view.findByTestId('study-lines');
    drawing(run)('a3');
    expect(layer(run, 'shapes')).toContain('circle:primary@a3');
    run.move('e2e4');
    expect(layer(run, 'shapes')).toEqual([]);
    const draw = drawing(run);
    draw('d5');
    draw('b1', 'c3');
    marked(run);
    await run.details('Analysis');
    run.click('Board markings');
    expect(run.view.getByText('Green highlight on d5')).toBeVisible();
    expect(run.view.getByText('Green arrow from b1 to c3')).toBeVisible();
    run.click('Start');
    expect(layer(run, 'squares')).not.toContain('highlight:ring@d5');
    expect(layer(run, 'arrows')).not.toContain('arrow:primary@b1-c3');
    expect(layer(run, 'shapes')).toEqual([]);
    run.click('1. e4 · Marked board');
    marked(run);
  } finally {
    run.view.unmount();
  }
  const restored = controls(run.kv);
  try {
    await restored.details('Analysis');
    restored.click('1. e4 · Marked board');
    restored.view.closeTools();
    marked(restored);
    const draw = drawing(restored);
    draw('d5');
    expect(layer(restored, 'squares')).not.toContain('highlight:ring@d5');
    expect(layer(restored, 'arrows')).toContain('arrow:primary@b1-c3');
    draw('b1', 'c3');
    expect(layer(restored, 'arrows')).toEqual([]);
    await restored.details('Analysis');
    expect(restored.view.getByText('1. e4')).toBeVisible();
  } finally {
    restored.view.unmount();
  }
  const saved = await session(run.kv);
  try {
    expect(saved.book.entries()[0]?.actions).toEqual(['e2e4']);
    expect(saved.book.entries()[0]?.notes).toBeUndefined();
  } finally {
    saved.close();
  }
});

test('canceling a drag and drawing during rehearsal leave saved markings untouched', async () => {
  const run = controls();
  try {
    await run.view.findByTestId('study-lines');
    run.move('e2e4');
    const draw = drawing(run);
    draw('d5');
    draw('g1', 'f3', 'pointercancel');
    expect(layer(run, 'arrows')).toEqual([]);
    run.move('e7e5');
    await run.details('Train');
    run.click('Play as Black');
    expect(run.view.getByText('Black to move')).toBeTruthy();
    const practice = drawing(run);
    const d5FromBlack = 'e4';
    practice(d5FromBlack);
    practice('g1', 'f3');
    expect(layer(run, 'arrows')).toEqual([]);
    expect(layer(run, 'shapes')).toEqual([]);
    expect(layer(run, 'squares')).not.toContain('highlight:ring@d5');
    run.click('Analyze');
    await run.details('Analysis');
    run.click('1. e4 · Marked board');
    run.click('Board markings');
    expect(run.view.getByText('Green highlight on d5')).toBeVisible();
    expect(
      run.view.getAllByRole('button', { name: /^Remove Green / })
    ).toHaveLength(1);
  } finally {
    run.view.unmount();
  }
});
