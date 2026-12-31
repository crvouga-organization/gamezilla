import { advanceStoryTime } from '@platform/ui-semantic-client/testing/examples';
import { expect, userEvent, within } from 'storybook/test';
import { LOCK_ON_MS } from './battleship-board';

export function outlastLockOn(root: HTMLElement): void {
  advanceStoryTime(root, LOCK_ON_MS);
}

export function aimCell(root: HTMLElement, cell: string): HTMLElement {
  return within(root).getByTestId(`game-session-board-target-${cell}`);
}

function smallestSquare(root: HTMLElement): number {
  const view = root.ownerDocument.defaultView;
  const underBrowserBars = view !== null && view.innerHeight < 360;
  return underBrowserBars ? 24 : 32;
}

export async function assertWholeBoardAim(root: HTMLElement, aimed = false) {
  const canvas = within(root);
  const status = canvas.getByTestId('game-session-board-confirmation');
  const grid = canvas.getByTestId('game-session-board-target-grid');
  await assertTargetViewport(root, [
    status,
    grid,
    canvas.getByTestId('game-session-seat-near'),
  ]);
  await expect(grid.closest('[inert]')).toBeNull();
  await expect(grid.querySelectorAll('[data-cell]')).toHaveLength(100);
  await expect(
    canvas.getByTestId('game-session-board-target-j10').getBoundingClientRect()
      .width
  ).toBeGreaterThanOrEqual(smallestSquare(root));
  await expect(grid.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    status.getBoundingClientRect().top
  );
  if (aimed) await expect(status).toHaveTextContent('Locking on J10');
}

export async function assertTargetViewport(
  root: HTMLElement,
  elements: HTMLElement[]
) {
  const viewport = root.ownerDocument.defaultView;
  if (viewport === null)
    throw new Error('Target board requires a browser viewport');
  for (const element of elements) {
    const bounds = element.getBoundingClientRect();
    await expect(bounds.left).toBeGreaterThanOrEqual(0);
    await expect(bounds.top).toBeGreaterThanOrEqual(0);
    await expect(bounds.right).toBeLessThanOrEqual(viewport.innerWidth);
    await expect(bounds.bottom, element.dataset['testid']).toBeLessThanOrEqual(
      viewport.innerHeight
    );
  }
}

export async function correctAim(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await assertWholeBoardAim(canvasElement);
  await userEvent.click(aimCell(canvasElement, 'b1'));
  await expect(
    canvas.getByTestId('game-session-board-lock-on')
  ).toHaveTextContent('Locking on B1');
  const targetBounds = aimCell(canvasElement, 'j10').getBoundingClientRect();
  const smallest = smallestSquare(canvasElement);
  await expect(targetBounds.width).toBeGreaterThanOrEqual(smallest);
  await expect(targetBounds.height).toBeGreaterThanOrEqual(smallest);
  await userEvent.pointer([
    { keys: '[TouchA]', target: aimCell(canvasElement, 'j9') },
  ]);
  await expect(aimCell(canvasElement, 'j9')).toHaveAccessibleName('Fire at J9');
  await userEvent.pointer([
    { keys: '[TouchA]', target: aimCell(canvasElement, 'j10') },
  ]);
  await assertWholeBoardAim(canvasElement, true);
}
