import { expect, userEvent, waitFor, within } from 'storybook/test';
import { textLineTops } from './game-frame-table.example';

const MAX_DOM_DEPTH = 10_000;

function ancestorElements(element: HTMLElement): HTMLElement[] {
  const ancestors: HTMLElement[] = [];
  let parent = element.parentElement;
  for (let depth = 0; depth < MAX_DOM_DEPTH; depth++) {
    if (parent === null) return ancestors;
    ancestors.push(parent);
    parent = parent.parentElement;
  }
  throw new Error('The board is nested deeper than the layout check reads');
}

async function playingArea(board: HTMLElement) {
  const surface = board.getBoundingClientRect();
  if (!board.hasAttribute('data-public-trick')) return surface;
  const area = board.closest('[data-game-board]')?.getBoundingClientRect();
  if (!area) throw new Error('The table needs a board region');
  await expect(surface.left).toBeCloseTo(area.left, 0);
  await expect(surface.right).toBeCloseTo(area.right, 0);
  await expect(surface.top).toBeGreaterThanOrEqual(area.top - 1);
  await expect(surface.bottom).toBeLessThanOrEqual(area.bottom + 1);
  await expect(
    Math.abs(surface.top - area.top - (area.bottom - surface.bottom))
  ).toBeLessThanOrEqual(1);
  return area;
}

export async function expectBoardFirst(
  canvasElement: HTMLElement,
  terminal = false
) {
  const canvas = within(canvasElement);
  const board = await canvas.findByTestId('game-session-board');
  const view = canvasElement.ownerDocument.defaultView;
  if (!view) throw new Error('The board needs a browser viewport');
  await expect(view.scrollY).toBe(0);
  for (const ancestor of ancestorElements(board))
    await expect(ancestor.scrollTop).toBe(0);
  await canvasElement.ownerDocument.fonts.ready;
  if (view.innerWidth >= 880) {
    const region = board.closest('[data-game-board]');
    if (!region) throw new Error('The rack needs a board region');
    await waitFor(() =>
      expect(board.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        region.getBoundingClientRect().bottom
      )
    );
  }
  const box = await playingArea(board);
  if (view.innerWidth <= 320) {
    await expect(box.width).toBe(view.innerWidth);
  } else {
    await expect(box.width).toBeGreaterThan(
      view.innerWidth < 880
        ? Math.min(320, view.innerHeight / 2)
        : Math.max(319, view.innerHeight - 384)
    );
  }
  await expect(box.left).toBeGreaterThanOrEqual(0);
  await expect(box.right).toBeLessThanOrEqual(view.innerWidth);
  await expect(box.top).toBeLessThan(
    terminal ? 440 : view.innerWidth < 880 ? 420 : 280
  );
  return { canvas, view, board };
}

export async function expectTerminalVisible(canvasElement: HTMLElement) {
  const { canvas, view, board } = await expectBoardFirst(canvasElement, true);
  const dialog = canvas.getByRole('dialog', { name: 'Game over' });
  const headline = within(dialog).getByTestId('game-session-result-headline');
  const rematch = within(dialog).getByTestId('game-session-rematch');
  await expect(headline.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  rematch.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  await expect(rematch.getBoundingClientRect().bottom).toBeLessThan(
    view.innerHeight
  );
  await expect(dialog.contains(headline)).toBe(true);
  await expect(dialog.contains(rematch)).toBe(true);
  const controls = canvasElement.querySelector<HTMLElement>(
    '[data-game-slot="controls"]'
  );
  await expect(controls).not.toBeNull();
  if (controls !== null) {
    await expect(
      within(controls).getAllByTestId('game-session-rematch')
    ).toHaveLength(1);
  }
  const before = board.getBoundingClientRect().toJSON();
  await userEvent.click(canvas.getByTestId('game-result-close'));
  await expect(board.getBoundingClientRect().toJSON()).toEqual(before);
  await userEvent.click(canvas.getByTestId('game-show-result'));
  await expect(board.getBoundingClientRect().toJSON()).toEqual(before);
  const reopened = canvas.getByRole('dialog', { name: 'Game over' });
  await expect(
    within(reopened).getAllByTestId('game-session-rematch')
  ).toHaveLength(1);
  await expect(
    within(reopened).getByRole('button', { name: 'Review moves' })
  ).toBeVisible();
  await expect(
    within(reopened).queryByTestId('game-session-history-stats')
  ).toBeNull();
}

export async function expectResultFocusReturn(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const showResult = canvas.getByRole('button', { name: 'Show result' });
  await expect(showResult).toBeVisible();
  showResult.focus();
  await userEvent.keyboard('{Enter}');
  const reopened = await canvas.findByRole('dialog', { name: 'Game over' });
  await waitFor(() =>
    expect(reopened.contains(canvasElement.ownerDocument.activeElement)).toBe(
      true
    )
  );
  await userEvent.keyboard('{Escape}');
  await waitFor(() =>
    expect(canvas.getByRole('button', { name: 'Show result' })).toHaveFocus()
  );
}

export async function expectReviewControls(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const view = canvasElement.ownerDocument.defaultView;
  if (!view) throw new Error('Review needs a browser viewport');
  await canvasElement.ownerDocument.fonts.ready;
  for (const id of [
    'game-session-reviewing',
    'game-session-go-to-move',
    'game-session-back-to-live',
    'game-session-review-first',
    'game-session-review-back',
    'game-session-review-forward',
    'game-session-review-live',
  ]) {
    const control = await canvas.findByTestId(id);
    const slot = control.closest('[data-game-slot], [data-game-information]');
    if (!slot) throw new Error(`Missing review region for ${id}`);
    await waitFor(() => {
      const box = control.getBoundingClientRect();
      const region = slot.getBoundingClientRect();
      if (
        box.height <= 0 ||
        box.top < Math.max(0, region.top) - 1 ||
        box.bottom > Math.min(view.innerHeight, region.bottom) + 1
      )
        throw new Error(`Review control ${id} needs scrolling`);
    });
  }
}

async function expectLabelsOnOneLine(seat: HTMLElement) {
  const labels = seat.querySelectorAll(
    '.textLabel, [data-component="GameSeatStat"]'
  );
  await expect(labels.length).toBeGreaterThan(0);
  const box = seat.getBoundingClientRect();
  for (const label of labels) {
    const drawn = label.getBoundingClientRect();
    if (drawn.width === 0) continue;
    const tops = textLineTops(label);
    await expect(
      tops.size,
      `one line for ${label.outerHTML.slice(0, 400)}: tops ${[...tops].join(', ')}`
    ).toBe(1);
    await expect(drawn.left).toBeGreaterThanOrEqual(box.left);
    await expect(drawn.right).toBeLessThanOrEqual(box.right);
  }
}

function seatsStackInRail(boxes: DOMRect[]): boolean {
  if (window.innerWidth >= 1024) return true;
  const shortLandscape = window.innerWidth >= 550 && window.innerHeight < 440;
  return shortLandscape && new Set(boxes.map((box) => box.left)).size === 1;
}

export async function expectFourSeatRail(seats: HTMLElement[]) {
  const boxes = seats.map((seat) => seat.getBoundingClientRect());
  const [first, second, third, fourth] = boxes;
  if (!first || !second || !third || !fourth)
    throw new Error('Four seats are required');
  const column = seatsStackInRail(boxes);
  const rowTops = new Set(boxes.map((box) => box.top));
  await expect(rowTops.size).toBeLessThanOrEqual(column ? 4 : 2);
  for (const [before, after] of [
    [first, second],
    [second, third],
    [third, fourth],
  ] as const) {
    if (column) {
      await expect(after.left).toBe(before.left);
      await expect(after.top).toBeGreaterThanOrEqual(before.bottom);
    } else if (after.top === before.top) {
      await expect(after.left).toBeGreaterThanOrEqual(before.right);
    } else {
      await expect(after.top).toBeGreaterThanOrEqual(before.bottom);
      await expect(after.left).toBe(first.left);
    }
  }
  await expect(first.left).toBeGreaterThanOrEqual(0);
  await expect(fourth.right).toBeLessThanOrEqual(window.innerWidth);
  for (const seat of seats) {
    await expect(seat.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44
    );
    await expectLabelsOnOneLine(seat);
  }
}

function latestTurn(list: HTMLElement): HTMLElement {
  const turn = list.querySelector<HTMLElement>('li[data-current-turn="true"]');
  if (turn === null) throw new Error('The record needs a latest move');
  return turn;
}

export function checkMoveTarget(list: HTMLElement) {
  const turn = latestTurn(list);
  const button = turn.querySelector('button[aria-current="step"]');
  if (!button) throw new Error('The latest move needs a selected button');
  const row = turn.getBoundingClientRect();
  if (row.height < 44 || row.width < 44)
    throw new Error('The latest move needs a full tap target');
  const y = row.top + row.height / 2;
  const marker = turn.querySelector('[data-seat-color], [data-mark]');
  const box = marker?.getBoundingClientRect();
  const points = [row.left + 2, row.right - 2];
  if (box) points.push(box.left + box.width / 2);
  for (const x of points) {
    const hit = turn.ownerDocument.elementFromPoint(x, y);
    if (!button.contains(hit))
      throw new Error(
        'The number, seat and notation must select the same move'
      );
  }
  for (const edge of [row.top + 1, row.bottom - 1]) {
    const middle = row.left + row.width / 2;
    if (!button.contains(turn.ownerDocument.elementFromPoint(middle, edge)))
      throw new Error('The current move must be visible from top to bottom');
  }
}

export async function expectLatestMoveWhole(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  await expect(page.queryByTestId('game-session-record')).toBeNull();
  await userEvent.click(
    await within(canvasElement).findByTestId('board-moves')
  );
  const record = await page.findByTestId('game-session-record');
  const list = record.querySelector<HTMLElement>(
    '[data-component="GameMoveList"]'
  );
  if (list === null) throw new Error('The record needs its move list');
  const turn = latestTurn(list);
  await waitFor(() => {
    const frame = list.getBoundingClientRect();
    const chip = turn.getBoundingClientRect();
    if (
      chip.left < frame.left ||
      chip.right > frame.right ||
      chip.top < frame.top ||
      chip.bottom > frame.bottom
    )
      throw new Error('The latest move reaches past its move list');
    checkMoveTarget(list);
  });
  const chip = turn.getBoundingClientRect();
  for (const part of turn.children) {
    const box = part.getBoundingClientRect();
    if (box.width === 0 || box.top >= chip.bottom) continue;
    await expect(box.left).toBeGreaterThanOrEqual(chip.left);
    await expect(box.right).toBeLessThanOrEqual(chip.right);
    await expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth + 1);
  }
}
