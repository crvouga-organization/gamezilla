import { expect, test } from 'bun:test';
import {
  type ChessBoardLayer,
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { controls } from './study-view';

type Study = ReturnType<typeof controls>;
const pgn = '1. e4 {Center [%cal Ge2e4,Rb1c3] [%csl Ye4]} e5 *';

function field(run: Study) {
  const input = run.view.getByRole('textbox', { name: 'Study PGN' });
  if (!(input instanceof HTMLTextAreaElement)) throw new Error('Missing PGN');
  return input;
}

async function paste(run: Study, source: string) {
  await run.details('Import/export');
  run.click('Import or export PGN');
  fireEvent.input(field(run), { target: { value: source } });
  flush();
  run.click('Import and analyze');
  await run.details('Analysis');
}

function layer(run: Study, name: ChessBoardLayer) {
  const id = chessBoardLayerTestId('chess-study-board', name);
  return parseChessBoardPaint(run.view.queryByTestId(id)?.textContent ?? null);
}

function strokes(run: Study) {
  const id = chessBoardLayerTestId('chess-study-board', 'arrows');
  const paths = run.view.getByTestId(id).querySelectorAll('path[stroke]');
  return [...paths].map((path) => path.getAttribute('stroke'));
}

function marked(run: Study) {
  run.click('1. e4 · Marked board');
  expect(layer(run, 'arrows')).toContain('arrow:primary@e2-e4');
  expect(layer(run, 'arrows')).toContain('arrow:danger@b1-c3');
  expect(strokes(run)).toContain('var(--ui-color-success)');
  expect(strokes(run)).toContain('var(--ui-color-destructive)');
  expect(layer(run, 'squares')).toContain('highlight:ring@e4');
  const squares = run.view.getByTestId(
    chessBoardLayerTestId('chess-study-board', 'squares')
  );
  const ring = squares.querySelector<HTMLElement>(
    '[style*="--cell-highlight"]'
  );
  expect(ring?.style.getPropertyValue('--cell-highlight')).toBe(
    'var(--ui-color-reward)'
  );
  expect(
    run.view.getByRole('textbox', { name: 'Comment on 1. e4' })
  ).toHaveValue('Center');
}

function unmarked(run: Study, last: string) {
  expect(layer(run, 'squares')).toContain('last-move@' + last);
  expect(layer(run, 'squares')).not.toContain('highlight:ring@e4');
  expect(layer(run, 'arrows')).toEqual([]);
}

test('imported marks follow the annotated ply and stay hidden while rehearsing the same position', async () => {
  const run = controls();
  try {
    await paste(run, pgn);
    marked(run);
    run.click('1... e5');
    unmarked(run, 'e5');
    run.view.tab('Train');
    run.click('Play as Black');
    expect(run.view.getByText('Black to move')).toBeTruthy();
    unmarked(run, 'e4');
    run.click('Hint');
    expect(layer(run, 'arrows')).toEqual(['arrow:primary@e7-e5']);
    run.click('Analyze');
    await run.details('Analysis');
    marked(run);
  } finally {
    run.view.unmount();
  }
});

test('a saved arrow replaces a matching continuation until the markings are cleared', async () => {
  const run = controls();
  const { view, click } = run;
  const choose = (name: string) =>
    fireEvent.click(view.getByRole('radio', { name }));
  const square = (field: string, name: string) => {
    fireEvent.click(
      view.getByRole('button', { name: new RegExp(`^${field} `) })
    );
    fireEvent.click(view.getByRole('option', { name }));
  };
  try {
    await paste(run, pgn);
    marked(run);
    expect(layer(run, 'arrows')).toContain('arrow:primary@e7-e5');
    click('Board markings');
    choose('Arrow');
    choose('Blue');
    square('From', 'e7');
    square('To', 'e5');
    click('Add arrow');
    expect(layer(run, 'arrows')).toContain('arrow:secondary@e7-e5');
    expect(layer(run, 'arrows')).not.toContain('arrow:primary@e7-e5');
    expect(strokes(run)).toContain('var(--ui-color-info)');
    click('1... e5');
    marked(run);
    expect(layer(run, 'arrows')).toContain('arrow:secondary@e7-e5');
    click('Board markings');
    click('Clear markings');
    expect(layer(run, 'arrows')).toEqual(['arrow:primary@e7-e5']);
    expect(layer(run, 'squares')).not.toContain('highlight:ring@e4');
    view.tab('Import/export');
    click('Import or export PGN');
    click('Export current line to PGN field');
    expect(field(run).value).toContain('1. e4 {Center} *');
  } finally {
    view.unmount();
  }
});

test('board marks and prose survive reopening and importing an exported study on a fresh device', async () => {
  const run = controls();
  try {
    await paste(run, pgn);
  } finally {
    run.view.unmount();
  }
  const restored = controls(run.kv);
  let exported: string;
  try {
    await restored.details('Analysis');
    marked(restored);
    restored.view.tab('Import/export');
    restored.click('Import or export PGN');
    restored.click('Export entire study');
    exported = field(restored).value;
    expect(exported).toContain('[%cal Ge2e4,Rb1c3]');
    expect(exported).toContain('[%csl Ye4]');
  } finally {
    restored.view.unmount();
  }
  const fresh = controls();
  try {
    await paste(fresh, exported);
    marked(fresh);
    fresh.click('1... e5');
    unmarked(fresh, 'e5');
  } finally {
    fresh.view.unmount();
  }
});
