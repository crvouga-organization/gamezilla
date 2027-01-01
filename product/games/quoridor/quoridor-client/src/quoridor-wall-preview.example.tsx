import { expect, userEvent, within } from 'storybook/test';
import {
  expectQuoridorTargetVisible,
  expectQuoridorWorkingArea,
} from './quoridor-precision.example';

export async function expectQuoridorSpatialArea(canvasElement: HTMLElement) {
  await expectQuoridorWorkingArea(canvasElement);
  const canvas = within(canvasElement);
  const board = canvas.getByTestId('game-session-board');
  const view = canvasElement.ownerDocument.defaultView;
  if (!view) throw new Error('The story requires a browser window');
  const minimum =
    view.innerWidth >= 1000 ? 440 : Math.min(view.innerWidth - 32, 364);
  await expect(board.getBoundingClientRect().width).toBeGreaterThanOrEqual(
    minimum
  );
  if (canvas.queryByTestId('game-session-board-coordinates')) return;
  for (const name of ['Horizontal wall', 'Vertical wall'])
    await expect(canvas.getByRole('button', { name })).toHaveTextContent(name);
}

export async function expectQuoridorWallPreview(
  canvasElement: HTMLElement,
  options: { readonly refused?: boolean } = {}
) {
  const canvas = within(canvasElement);
  const view = canvasElement.ownerDocument.defaultView;
  if (!view) throw new Error('The story requires a browser window');
  await expectQuoridorSpatialArea(canvasElement);
  for (const id of ['wall-commit', 'wall-cancel'])
    await expectQuoridorTargetVisible(
      canvas.getByTestId(`game-session-board-${id}`)
    );
  const sides = ['top', 'right', 'bottom', 'left'] as const;
  const marked = (kind: 'edge' | 'preview-edge') =>
    [
      ...canvasElement.querySelectorAll(
        '[data-testid^="game-session-board-action-"]'
      ),
    ].flatMap((cell) =>
      sides
        .filter((side) => cell.getAttribute(`data-${kind}-${side}`) === 'true')
        .map((side) => ({ cell, side }))
    );
  const previews = marked('preview-edge');
  if (options.refused === true)
    await expect(previews.length).toBeLessThanOrEqual(4);
  else await expect(previews.length).toBe(4);
  for (const { cell } of previews)
    await expect(cell.getBoundingClientRect().width).toBeGreaterThanOrEqual(
      view.innerWidth >= 1000 ? 40 : 32
    );
  const bar = canvasElement.querySelector('[data-preview-wall]');
  if (!bar) throw new Error('The proposed wall is not drawn');
  const style = view.getComputedStyle(bar, '::after');
  const axis =
    bar.getAttribute('data-preview-wall') === 'v' ? 'height' : 'width';
  await expect(parseFloat(style[axis])).toBeGreaterThan(
    bar.getBoundingClientRect()[axis] * 2
  );
}

const BOARD = 'game-session-board';

type Spot = { readonly cell: string; readonly x: number; readonly y: number };

async function tapQuoridorSquare(canvasElement: HTMLElement, spot: Spot) {
  const target = within(canvasElement)
    .getByTestId(BOARD)
    .querySelector<HTMLElement>(`[data-cell="${spot.cell}"]`);
  if (!target) throw new Error(`The board has no square ${spot.cell}`);
  const bounds = target.getBoundingClientRect();
  const coords = {
    clientX: bounds.left + bounds.width * spot.x,
    clientY: bounds.top + bounds.height * spot.y,
  };
  await userEvent.pointer([
    { target, keys: '[TouchA>]', coords },
    { target, keys: '[/TouchA]', coords },
  ]);
  return { target, bounds };
}

async function expectTurnChoice(canvasElement: HTMLElement, wall: boolean) {
  const canvas = within(canvasElement);
  const move = await canvas.findByTestId(`${BOARD}-turn-move`);
  const place = canvas.getByTestId(`${BOARD}-turn-wall`);
  await expect(move).toHaveAttribute('aria-pressed', String(!wall));
  await expect(place).toHaveAttribute('aria-pressed', String(wall));
  await expect(move.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    canvas.getByTestId(BOARD).getBoundingClientRect().bottom
  );
  for (const choice of [move, place]) await expectQuoridorTargetVisible(choice);
}

async function expectWallDecision(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const board = canvas.getByTestId(BOARD).getBoundingClientRect();
  for (const id of ['wall-rotate', 'wall-cancel', 'wall-commit']) {
    const control = await canvas.findByTestId(`${BOARD}-${id}`);
    await expectQuoridorTargetVisible(control);
    await expect(control.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      board.bottom
    );
  }
  await expect(canvasElement.querySelector('[data-preview-wall]')).not.toBe(
    null
  );
}

export async function playQuoridorWallChoice(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await expectTurnChoice(canvasElement, false);
  const top = canvas.getByTestId(BOARD).getBoundingClientRect().top;
  await userEvent.click(canvas.getByTestId(`${BOARD}-turn-wall`));
  await expectTurnChoice(canvasElement, true);
  await tapQuoridorSquare(canvasElement, { cell: 'g6', x: 0.5, y: 0.1 });
  await expectWallDecision(canvasElement);
  await userEvent.click(canvas.getByTestId(`${BOARD}-wall-cancel`));
  await expect(canvasElement.querySelector('[data-preview-wall]')).toBe(null);
  await expectTurnChoice(canvasElement, true);
  await tapQuoridorSquare(canvasElement, { cell: 'c3', x: 0.8, y: 0.3 });
  await expectWallDecision(canvasElement);
  await expect(canvas.getByTestId(`${BOARD}-action-c3v`)).toHaveAttribute(
    'data-preview-edge-right',
    'true'
  );
  await expect(canvas.getByTestId(BOARD).getBoundingClientRect().top).toBe(top);
  await userEvent.click(canvas.getByTestId(`${BOARD}-wall-rotate`));
  await expect(canvas.getByTestId(`${BOARD}-action-c3h`)).toHaveAttribute(
    'data-preview-edge-top',
    'true'
  );
  await expect(canvas.getByTestId(`${BOARD}-action-c3h`)).toHaveAttribute(
    'data-edge-top',
    'false'
  );
  await userEvent.click(canvas.getByTestId(`${BOARD}-wall-commit`));
  await expect(await canvas.findByTestId(`${BOARD}-action-c3`)).toHaveAttribute(
    'data-edge-top',
    'true'
  );
}

async function expectBoardNotice(
  canvasElement: HTMLElement,
  words: string,
  press: Awaited<ReturnType<typeof tapQuoridorSquare>>
) {
  const notice = canvasElement.querySelector('[data-board-refusal]');
  if (!notice) throw new Error('The board shows no refusal');
  await expect(notice).toHaveTextContent(words);
  const board = within(canvasElement).getByTestId(BOARD);
  const bounds = notice.getBoundingClientRect();
  const frame = board.getBoundingClientRect();
  await expect(bounds.height).toBeGreaterThan(0);
  await expect(bounds.top).toBeLessThan(frame.bottom);
  await expect(bounds.bottom).toBeGreaterThan(frame.top);
  await expect(bounds.top).toBeGreaterThanOrEqual(frame.top);
  await expect(bounds.bottom).toBeLessThanOrEqual(frame.bottom);
  await expect(press.target.getBoundingClientRect().toJSON()).toEqual(
    press.bounds.toJSON()
  );
  const squares = [
    ...board.querySelectorAll(`[data-testid^="${BOARD}-action-"]`),
  ].map((square) => square.getBoundingClientRect());
  await expect(squares.length).toBeGreaterThan(0);
  const hidden = squares.filter((square) => {
    const middle = square.top + square.height / 2;
    return bounds.top < middle && bounds.bottom > middle;
  });
  await expect(hidden).toHaveLength(0);
  await expect(bounds.left).toBeGreaterThanOrEqual(frame.left);
  await expect(bounds.right).toBeLessThanOrEqual(frame.right);
}

export async function playQuoridorWallRefusal(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByTestId(`${BOARD}-turn-wall`));
  const press = await tapQuoridorSquare(canvasElement, {
    cell: 'e5',
    x: 0.95,
    y: 0.2,
  });
  await expectWallDecision(canvasElement);
  await expect(canvas.getByTestId(`${BOARD}-wall-commit`)).toBeDisabled();
  await expectBoardNotice(canvasElement, 'Crosses another wall', press);
}

export async function playQuoridorPawnRefusal(canvasElement: HTMLElement) {
  await expectTurnChoice(canvasElement, false);
  const press = await tapQuoridorSquare(canvasElement, {
    cell: 'e5',
    x: 0.5,
    y: 0.5,
  });
  await expectBoardNotice(canvasElement, 'Move to a marked square.', press);
}
