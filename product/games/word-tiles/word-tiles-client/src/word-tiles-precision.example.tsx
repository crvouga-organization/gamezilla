import { expect, waitFor, within } from 'storybook/test';
import {
  assertClear,
  checkInitialWordWorkspace,
  leastBoard,
  precisionBoardHeight,
} from './word-tiles-geometry.example';

function needsTouchZoom(board: HTMLElement): boolean {
  const slot = board.closest<HTMLElement>('[data-task="match"] > *');
  const view = board.ownerDocument.defaultView;
  if (
    !slot ||
    !view?.matchMedia('(any-pointer: coarse) and (orientation: landscape)')
      .matches
  )
    return false;
  const columns = Number(board.dataset['columns']);
  const fitted =
    (Math.min(slot.clientWidth, slot.clientHeight - 20) - 20 - (columns - 1)) /
    columns;
  return fitted < 44;
}

async function expectZoomButton(toggle: HTMLElement, board: DOMRect) {
  const box = toggle.getBoundingClientRect();
  await expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await expect(box.top).toBeGreaterThanOrEqual(board.bottom);
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  for (const [dx, dy] of [
    [0, 0],
    [-21, 0],
    [21, 0],
    [0, -21],
    [0, 21],
  ] as const) {
    const hit = toggle.ownerDocument.elementFromPoint(x + dx, y + dy);
    await expect(toggle.contains(hit)).toBe(true);
  }
}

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
  const touchZoom = needsTouchZoom(board);
  const enlarged =
    touchZoom ||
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
  await expect(square.width).toBeGreaterThanOrEqual(
    touchZoom ? 44 : least.cell
  );
  await expect(square.height).toBeGreaterThanOrEqual(
    touchZoom ? 44 : least.cell
  );
  if (touchZoom) {
    const toggle = canvas.getByRole('button', { name: 'Show whole board' });
    await expectZoomButton(toggle, bounds);
  }
}

export async function checkPlayerTurn(
  canvasElement: HTMLElement,
  prompt: 'play' | 'draw'
) {
  const canvas = within(canvasElement);
  await expect(
    await canvas.findByTestId('game-session-board-cell-i9')
  ).toHaveAccessibleName(/last move/);
  await expect(
    canvas.getByTestId('game-session-board-cell-i8')
  ).toHaveAccessibleName(/committed$/);
  if (prompt === 'draw')
    await expect(
      await canvas.findByTestId('game-session-board-status')
    ).toHaveTextContent('Answer the draw offer. Taking your turn declines it.');
  await expect(
    canvas.getAllByRole('button', { name: 'Play word' })
  ).toHaveLength(1);
  await checkInitialWordWorkspace(canvasElement);
  await expectPrecisionDefault(canvasElement, 'game-session-board');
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
