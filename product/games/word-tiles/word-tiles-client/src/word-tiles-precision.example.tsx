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
  const enlarged =
    least.lettersBeside ||
    canvasElement.ownerDocument.defaultView?.matchMedia('(max-width: 639px)')
      .matches;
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
