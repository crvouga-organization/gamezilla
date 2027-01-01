import { expect, waitFor, within } from 'storybook/test';
import {
  assertClear,
  leastBoard,
  precisionBoardHeight,
} from './word-tiles-geometry.example';

export async function expectPrecisionDefault(
  canvasElement: HTMLElement,
  testId: string
) {
  const canvas = within(canvasElement);
  const board = canvas.getByTestId(testId);
  const least = leastBoard(board);
  const view = canvasElement.ownerDocument.defaultView;
  const puzzleBeside =
    board.closest('[data-task="puzzle"]:not([data-fill])') !== null &&
    view?.matchMedia('(min-width: 33rem) and (max-height: 30rem)').matches ===
      true;
  const enlarged =
    least.lettersBeside ||
    puzzleBeside ||
    view?.matchMedia('(max-width: 639px)').matches === true;
  await expect(board).toHaveAttribute('data-enlarged', String(enlarged));
  if (!enlarged) return;
  const viewport = canvas.getByRole('region', {
    name: 'Scrollable word board',
  });
  await assertClear(viewport, false);
  const bounds = viewport.getBoundingClientRect();
  await expect(bounds.width).toBeGreaterThanOrEqual(least.width);
  await expect(bounds.height).toBeGreaterThanOrEqual(
    precisionBoardHeight(canvasElement.ownerDocument)
  );
  const center = canvas.getByTestId(`${testId}-cell-h8`);
  await waitFor(() => assertClear(center));
  const square = center.getBoundingClientRect();
  await expect(square.width).toBeGreaterThanOrEqual(least.cell);
  await expect(square.height).toBeGreaterThanOrEqual(least.cell);
}
export function scrollPuzzleTo(canvasElement: HTMLElement, id: string) {
  const target = within(canvasElement).getByTestId(
    'word-tiles-puzzle-cell-' + id
  );
  target.scrollIntoView({
    behavior: 'instant',
    block: 'center',
    inline: 'center',
  });
}
