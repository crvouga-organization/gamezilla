import { present } from '@platform/assert-shared/present';
import { expect, userEvent, within } from 'storybook/test';

export function countdown(mode: 'solo' | 'shared') {
  return async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const canvas = within(canvasElement);
    if (mode === 'shared') await sharedTouchBounds(canvasElement);
    await expect(canvas.getByTestId('game-session-status')).toHaveTextContent(
      mode === 'shared'
        ? 'Swipe your half · Ember left, Comet right.'
        : 'Swipe or use arrow keys to steer Comet.'
    );
    await expect(
      canvas.getByRole('button', { name: 'How to play' })
    ).toBeVisible();
  };
}

async function swipe(arena: HTMLElement, fraction: number) {
  const bounds = arena.getBoundingClientRect();
  const x = bounds.left + bounds.width * fraction;
  const y = bounds.top + bounds.height * 0.5;
  await userEvent.pointer([
    { target: arena, keys: '[TouchA>]', coords: { clientX: x, clientY: y } },
    {
      target: arena,
      pointerName: 'TouchA',
      coords: { clientX: x, clientY: y - 30 },
    },
    { target: arena, keys: '[/TouchA]' },
  ]);
}

export async function sharedTouchBounds(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const arena = canvas.getByTestId('game-session-board-arena');
  const left = canvas.getByTestId('game-session-board-arena-touch-0');
  const right = canvas.getByTestId('game-session-board-arena-touch-1');
  const wall = present(
    arena.querySelector('svg > g > rect:last-of-type'),
    "arena.querySelector('svg > g > rect:last-of-type')"
  );
  const bounds = arena.getBoundingClientRect();
  const board = present(arena.closest('[data-game-board]'), 'game board');
  const a = left.getBoundingClientRect();
  const b = right.getBoundingClientRect();
  await expect(left).toHaveTextContent('Left: Ember');
  await expect(right).toHaveTextContent('Right: Comet');
  await expect(a.width).toBeGreaterThan(0);
  await expect(a.left).toBeGreaterThanOrEqual(bounds.left);
  await expect(b.right).toBeLessThanOrEqual(bounds.right + 1);
  await expect(
    Math.abs(a.right - (bounds.left + bounds.width / 2))
  ).toBeLessThanOrEqual(1);
  await expect(a.right).toBeLessThanOrEqual(b.left + 1);
  await expect(Math.max(a.bottom, b.bottom)).toBeLessThanOrEqual(
    Math.min(
      board.getBoundingClientRect().bottom,
      canvasElement.ownerDocument.documentElement.clientHeight
    ) + 1
  );
  await expect(a.top).toBeGreaterThanOrEqual(
    wall.getBoundingClientRect().bottom - 1
  );
}

export async function sharedSwipe(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const arena = canvas.getByTestId('game-session-board-arena');
  const capture = arena.setPointerCapture;
  const release = arena.releasePointerCapture;
  arena.setPointerCapture = () => undefined;
  arena.releasePointerCapture = () => undefined;
  try {
    await swipe(arena, 0.75);
    await expect(
      canvas.getByTestId('game-session-board-arena-rider-0')
    ).toHaveAttribute('data-heading', 'up');
    await expect(
      canvas.getByTestId('game-session-board-arena-rider-1')
    ).toHaveAttribute('data-heading', 'left');
    await swipe(arena, 0.25);
    await expect(
      canvas.getByTestId('game-session-board-arena-rider-1')
    ).toHaveAttribute('data-heading', 'up');
    await expect(
      canvas.getByTestId('game-session-board-status')
    ).toHaveTextContent('You ride Comet. You ride Ember.');
  } finally {
    arena.setPointerCapture = capture;
    arena.releasePointerCapture = release;
  }
}
