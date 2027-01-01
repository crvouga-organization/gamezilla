import { expect, test } from 'bun:test';
import { NumberlinkPlayer } from '@product/numberlink-client/numberlink-player';
import {
  FIVE_BY_FIVE,
  SOLUTION,
} from '@product/numberlink-client/numberlink-player.example';
import { NumberlinkReview } from '@product/numberlink-client/numberlink-replay';
import { fireEvent } from '@solidjs/testing-library';
import {
  playerFixture,
  pointerOn,
  renderNumberlink,
  stubBoardGeometry,
} from './numberlink-client-fixture';

function practicePair() {
  const view = renderNumberlink(() => (
    <NumberlinkReview
      definition={JSON.stringify(FIVE_BY_FIVE)}
      state={JSON.stringify({ paths: SOLUTION })}
      disabled={false}
    />
  ));
  const button = (name: string) => view.getByRole('button', { name });
  const click = (name: string) => fireEvent.click(button(name));
  const joined = () =>
    view.queryAllByRole('button', { name: /endpoint .*, connected$/ });
  click('Review paths');
  expect(button('Practice this path')).toBeDisabled();
  click('Next path');
  click('Show only the current path');
  click('Practice this path');
  expect(document.activeElement).toBe(
    view.getByTestId('numberlink-board-cell-0')
  );
  expect(joined()).toHaveLength(8);
  return { view, button, click, joined };
}

test('a replay drill keeps the other routes fixed and returns to the isolated step', () => {
  const { view, click, joined, button } = practicePair();
  try {
    const board = view.getByTestId('numberlink-board');
    stubBoardGeometry(board, 250);
    expect(board).toHaveAttribute('data-swipe-ignore');
    const draw = pointerOn(board);
    expect(view.getByRole('status').textContent).toContain(
      'Redraw pair 1 between A1 and D3'
    );
    expect(button('Clear path')).toBeDisabled();
    draw('pointerdown', 225, 25);
    draw('pointermove', 225, 75);
    draw('pointerup', 225, 75);
    expect(view.getByRole('status').textContent).toContain(
      'Keep the other paths'
    );
    expect(joined()).toHaveLength(8);
    draw('pointerdown', 175, 125);
    for (const [x, y] of [
      [175, 75],
      [175, 25],
      [125, 25],
      [75, 25],
      [25, 25],
    ] as const)
      draw('pointermove', x, y);
    draw('pointerup', 25, 25);
    expect(view.getByRole('status').textContent).toContain('Pair 1 complete');
    expect(board).not.toHaveAttribute('data-swipe-ignore');
    expect(joined()).toHaveLength(10);
    click('Try again');
    expect(document.activeElement).toBe(
      view.getByTestId('numberlink-board-cell-0')
    );
    expect(board).toHaveAttribute('data-swipe-ignore');
    expect(joined()).toHaveLength(8);
    expect(button('Clear path')).toBeDisabled();
    click('Back to review');
    expect(document.activeElement).toBe(button('Practice this path'));
    expect(view.getByRole('status').textContent).toContain('Path 1 of 5');
    expect(joined()).toHaveLength(2);
    click('Show paths together');
    click('Show last path');
    expect(joined()).toHaveLength(10);
  } finally {
    view.unmount();
  }
});

test('keyboard practice can stop, clear and finish a path before reopening the saved solution', () => {
  const { view, click, joined } = practicePair();
  const cell = (index: number) =>
    view.getByTestId(`numberlink-board-cell-${index}`);
  const activate = (index: number) => {
    cell(index).focus();
    fireEvent.click(cell(index), { detail: 0 });
  };
  const trace = (index: number, key: string) =>
    fireEvent.keyDown(cell(index), { key });
  try {
    activate(0);
    trace(0, 'ArrowRight');
    activate(1);
    expect(view.getByRole('status').textContent).toContain('loose end');
    click('Clear path');
    expect(document.activeElement).toBe(cell(0));
    expect(joined()).toHaveLength(8);
    activate(0);
    for (const index of [0, 1, 2]) trace(index, 'ArrowRight');
    for (const index of [3, 8]) trace(index, 'ArrowDown');
    activate(13);
    expect(joined()).toHaveLength(10);
    expect(view.getByRole('status').textContent).toContain('Pair 1 complete');
    fireEvent.click(view.getByTestId('numberlink-review-close'));
    click('Review paths');
    expect(joined()).toHaveLength(0);
    click('Next path');
    expect(view.getByRole('status').textContent).toContain(
      'Pair 1 from A1 to D3'
    );
  } finally {
    view.unmount();
  }
});

test('checking a full-looking bridge announces the missing lane without prescribing an unverified redraw', async () => {
  const paths = ['A', 'B', 'C'].map((pairId, y) => ({
    pairId,
    cells: [0, 1, 2].map((x) => ({ x, y })),
  }));
  const view = renderNumberlink(() => (
    <NumberlinkReview
      definition="NL1:A1A/B1B/C1C;bridge=B2"
      state={JSON.stringify({ paths })}
      disabled={false}
    />
  ));
  try {
    fireEvent.click(view.getByRole('button', { name: 'Check paths' }));
    const note = await view.findByText(/A bridge lane at B2 is empty/);
    expect(note).toHaveAttribute('role', 'status');
    expect(note.textContent).toContain('1 gap left');
    expect(note.textContent).not.toContain('Try redrawing');
    const board = view.getByTestId('numberlink-board');
    expect(board.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
    expect(view.getByTestId('numberlink-board-cell-4')).toHaveAttribute(
      'aria-current',
      'true'
    );
    fireEvent.click(view.getByTestId('numberlink-review-close'));
    expect(view.queryByRole('dialog')).toBeNull();
  } finally {
    view.unmount();
  }
});

test('drawing, backtracking and reaching a match leave cues to the saved move', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    for (const cell of [1, 0, 1, 2]) f.pointer('pointermove', cell);
    f.pointer('pointerup', 2);
    expect(f.actions).toHaveLength(1);
    expect(f.cues).toEqual([]);
  } finally {
    f.view.unmount();
  }
});

// regression: numberlink-provisional-path-looks-saved
test('a path being drawn is marked provisional until it is saved', () => {
  const f = playerFixture();
  try {
    const line = () => f.board.querySelector('polyline[data-path="pair-1"]');
    const stitch = () => line()?.closest('g')?.querySelector('path');
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 1);
    expect(line()?.getAttribute('data-provisional')).toBe('true');
    const layer = line()?.closest('svg');
    expect(layer?.getAttribute('data-layer')).toBe('cables');
    expect(layer?.hasAttribute('data-live')).toBe(true);
    expect(stitch()).toBeNull();
    expect(
      f.board
        .querySelector('[data-loose-end="pair-1"]')
        ?.getAttribute('data-active')
    ).toBe('true');
    f.pointer('pointerup', 1);
    expect(f.actions).toHaveLength(1);
    expect(line()?.getAttribute('data-provisional')).toBe('false');
    expect(line()?.closest('svg') === layer).toBe(true);
    expect(layer?.hasAttribute('data-live')).toBe(false);
    expect(stitch()?.hasAttribute('stroke-dasharray')).toBe(true);
    expect(f.board.querySelectorAll('[data-path="pair-1"]')).toHaveLength(1);
  } finally {
    f.view.unmount();
  }
});

test('a saved cable stays mounted when a different stroke is cancelled', () => {
  const f = playerFixture();
  const saved = () => f.board.querySelector('[data-path="pair-1"]');
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 1);
    f.pointer('pointerup', 1);
    const layer = saved()?.closest('svg');
    expect(layer?.getAttribute('data-layer')).toBe('cables');
    f.pointer('pointerdown', 3);
    f.pointer('pointermove', 4);
    const active = f.board.querySelector('[data-path="pair-2"]');
    expect(active?.getAttribute('data-provisional')).toBe('true');
    expect(saved()?.closest('svg') === layer).toBe(true);
    expect(saved()?.getAttribute('points')).toBe('50,50 150,50');
    f.pointer('pointercancel', 4);
    expect(saved()?.closest('svg') === layer).toBe(true);
    expect(saved()?.getAttribute('points')).toBe('50,50 150,50');
    expect(f.board.querySelector('[data-path="pair-2"]')).toBeNull();
  } finally {
    f.view.unmount();
  }
});

test('direct stroke restores the saved cable and its label on cancel', () => {
  const f = playerFixture();
  const line = () => f.board.querySelector('[data-path="pair-1"]');
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 1);
    f.pointer('pointerup', 1);
    const saved = line()?.getAttribute('points');
    const cell = f.view.getByTestId('numberlink-board-cell-4');
    const label = cell.getAttribute('aria-label');
    f.pointer('pointerdown', 1);
    f.pointer('pointermove', 4);
    expect(line()?.hasAttribute('data-direct')).toBe(true);
    expect(cell.getAttribute('aria-label')).toBe('B2: path 1, unfinished');
    f.pointer('pointercancel', 4);
    expect(line()?.hasAttribute('data-direct')).toBe(false);
    expect(line()?.getAttribute('points')).toBe(saved);
    expect(cell.getAttribute('aria-label')).toBe(label);
    expect(f.actions).toHaveLength(1);
  } finally {
    f.view.unmount();
  }
});

test('a reverse stroke keeps its tip aligned through a turn', () => {
  const f = playerFixture();
  const line = () =>
    f.board.querySelector<SVGPolylineElement>('[data-path="pair-1"]');
  try {
    f.pointer('pointerdown', 2);
    f.pointer('pointermove', 1);
    const tip = () => f.board.querySelector('[data-loose-end="pair-1"]');
    expect(tip()?.getAttribute('cx')).toBe('150');
    expect(tip()?.getAttribute('cy')).toBe('50');
    f.pointer('pointermove', 0);
    expect(line()?.getAttribute('points')).toBe('250,50 50,50');
    f.pointer('pointermove', 1);
    f.pointer('pointermove', 4);
    expect(tip()?.getAttribute('cx')).toBe('150');
    expect(tip()?.getAttribute('cy')).toBe('150');
    expect(line()?.getAttribute('points')).toBe('250,50 150,50 150,150');
  } finally {
    f.view.unmount();
  }
});

test('live paths keep turns and save every cell along straight runs', () => {
  const f = playerFixture();
  const points = () =>
    f.board.querySelector('[data-path="pair-1"]')?.getAttribute('points');
  try {
    f.pointer('pointerdown', 0);
    for (const index of [1, 4, 7]) f.pointer('pointermove', index);
    expect(points()).toBe('50,50 150,50 150,250');
    f.pointer('pointermove', 4);
    expect(points()).toBe('50,50 150,50 150,150');
    f.pointer('pointermove', 7);
    f.pointer('pointerup', 7);
    expect(points()).toBe('50,50 150,50 150,150 150,250');
  } finally {
    f.view.unmount();
  }
});

// regression: numberlink-player-text-shifts-board
test('backtracking restores the cell label of a path crossed during a stroke', () => {
  const f = playerFixture();
  const label = () =>
    f.view.getByTestId('numberlink-board-cell-4').getAttribute('aria-label');
  try {
    f.pointer('pointerdown', 3);
    f.pointer('pointermove', 4);
    f.pointer('pointerup', 4);
    expect(label()).toBe('B2: path 2, unfinished');
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 1);
    f.pointer('pointermove', 4);
    expect(label()).toBe('B2: path 1, unfinished');
    f.pointer('pointermove', 1);
    expect(label()).toBe('B2: path 2, unfinished');
    f.pointer('pointercancel', 1);
    expect(label()).toBe('B2: path 2, unfinished');
  } finally {
    f.view.unmount();
  }
});

test('drawing, refusing and solving add no text around the board', () => {
  const f = playerFixture();
  const textOutsideCells = () =>
    [...f.view.container.querySelectorAll('*')]
      .filter(
        (node) =>
          node.closest('[data-component="PathGridBoard"]') === null &&
          node.children.length === 0 &&
          (node.textContent ?? '').trim() !== ''
      )
      .map((node) => node.textContent);
  try {
    const resting = textOutsideCells();
    f.pointer('pointerdown', 3);
    f.pointer('pointermove', 0);
    expect(textOutsideCells()).toEqual(resting);
    f.pointer('pointermove', 4);
    expect(textOutsideCells()).toEqual(resting);
    f.pointer('pointerup', 4);
    expect(textOutsideCells()).toEqual(resting);
    expect(f.view.queryByRole('alert')).toBeNull();
    for (const id of [
      'numberlink-drawing-status',
      'numberlink-progress',
      'numberlink-solved',
      'numberlink-drawing-help',
    ])
      expect(f.view.queryByTestId(id)).toBeNull();
  } finally {
    f.view.unmount();
  }
});

test('a solved board shows no notice of its own; the shell announces completion', () => {
  const view = renderNumberlink(() => (
    <NumberlinkPlayer
      definition={JSON.stringify(FIVE_BY_FIVE)}
      state={JSON.stringify({ paths: SOLUTION })}
      disabled={false}
      onAction={() => undefined}
    />
  ));
  try {
    expect(view.queryByTestId('numberlink-solved')).toBeNull();
    expect(view.queryByRole('status')).toBeNull();
    expect(view.queryByRole('alert')).toBeNull();
  } finally {
    view.unmount();
  }
});

test('Escape cancels a keyboard or pointer drawing without leaving a trace', () => {
  const f = playerFixture();
  try {
    const first = f.view.getByTestId('numberlink-board-cell-0');
    first.focus();
    fireEvent.click(first, { detail: 0 });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    fireEvent.keyDown(f.view.getByTestId('numberlink-board-cell-1'), {
      key: 'Escape',
    });
    expect(f.actions).toEqual([]);
    expect(f.board.querySelector('[data-provisional="true"]')).toBeNull();
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    f.pointer('pointerup', 1);
    expect(f.actions).toEqual([]);
    expect(f.board.querySelector('[data-path]')).toBeNull();
  } finally {
    f.view.unmount();
  }
});
