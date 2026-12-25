import { expect, userEvent, waitFor, within } from 'storybook/test';
import { puzzleAncestors, puzzleRectangle } from './puzzle-rectangle.example';

type Boundary = readonly [
  edge: string,
  actual: number,
  limit: number,
  minimum: boolean,
];

/** The platform touch-target floor, which short viewports fall back to. */
const SHORT_VIEWPORT_CELL = 24;

function cellBoundaries(cell: HTMLElement, minimumCell: number): Boundary[] {
  const bounds = cell.getBoundingClientRect();
  const result: Boundary[] = [
    ['width', bounds.width, minimumCell, true],
    ['height', bounds.height, minimumCell, true],
  ];
  for (const parent of puzzleAncestors(cell)) {
    const style = getComputedStyle(parent);
    const clip = parent.getBoundingClientRect();
    if (/hidden|clip|auto|scroll/.test(style.overflowY))
      result.push(
        ['top', bounds.top, clip.top, true],
        ['bottom', bounds.bottom, clip.bottom, false]
      );
    if (/hidden|clip|auto|scroll/.test(style.overflowX))
      result.push(
        ['left', bounds.left, clip.left, true],
        ['right', bounds.right, clip.right, false]
      );
  }
  return result;
}

export async function assertPuzzleBounds(canvasElement: HTMLElement) {
  const cells = canvasElement.querySelectorAll<HTMLElement>(
    'button[data-square]'
  );
  await expect(cells.length).toBe(64);
  const room = await assertPuzzleTouchSize(canvasElement);
  const minimumCell = room < 320 ? SHORT_VIEWPORT_CELL : 32;
  const violations = [];
  for (const cell of cells) {
    for (const [edge, actual, limit, minimum] of cellBoundaries(
      cell,
      minimumCell
    )) {
      if (!(minimum ? actual >= limit : actual <= limit))
        violations.push({
          square: cell.dataset['square'],
          edge,
          actual,
          limit,
          minimum,
        });
    }
  }
  await expect(violations).toEqual([]);
  await expect(
    canvasElement.querySelector('[data-component="ChessBoardFrame"]')
  ).toBeNull();
  await expect(canvasElement.querySelectorAll('text[data-ink]')).toHaveLength(
    16
  );
}

export async function checkPuzzleFirstRank(canvasElement: HTMLElement) {
  await assertPuzzleBounds(canvasElement);
  const canvas = within(canvasElement);
  const king = canvas.getByRole('button', { name: /^e1, White king/ });
  await waitFor(() => expect(king).toHaveAttribute('aria-disabled', 'false'));
  const bounds = king.getBoundingClientRect();
  await userEvent.pointer({
    target: canvas.getByRole('application', { name: /Chess board/ }),
    coords: {
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2,
    },
    keys: '[MouseLeft]',
  });
  await expect(king).toHaveAttribute('aria-pressed', 'true');
  await expect(
    canvas.getByRole('button', { name: /^f1, empty, Legal destination/ })
  ).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect(king).toHaveAttribute('aria-pressed', 'false');
}

export async function assertStablePuzzleRectangle(
  canvas: HTMLElement,
  before: ReturnType<typeof puzzleRectangle>,
  step: 'solved' | 'wrong-move' | 'retry' | 'keyboard-help'
) {
  const after = puzzleRectangle(canvas);
  for (const edge of ['left', 'top', 'width', 'height'] as const)
    await expect(
      Math.abs(after[edge] - before[edge]),
      `${step} ${edge}: ${JSON.stringify({ before, after })}`
    ).toBeLessThanOrEqual(1);
}

/**
 * The most a viewport leaves the board once the fixed rows are paid for: the
 * app bar, the companion, the information row and the command bar stack above
 * and below it in portrait; landscape pays the heading and status chrome.
 */
function boardHeightBudget(view: Window | null): number {
  if (!view) return Number.POSITIVE_INFINITY;
  if (view.innerWidth > view.innerHeight)
    return view.innerHeight - (53 + 48 + 3 + 20 + 4 + 2);
  return view.innerHeight - (57 + 88 + 44 + 56 + 4 + 4);
}

async function assertPuzzleTouchSize(canvas: HTMLElement): Promise<number> {
  const board = puzzleRectangle(canvas);
  const chrome = 2 * 16 + 16 + 4 + 2 * 2;
  const view = canvas.ownerDocument.defaultView;
  const minimum = Math.min(
    320,
    canvas.clientWidth - chrome,
    boardHeightBudget(view)
  );
  await expect(board.width).toBeGreaterThanOrEqual(minimum);
  return minimum;
}
