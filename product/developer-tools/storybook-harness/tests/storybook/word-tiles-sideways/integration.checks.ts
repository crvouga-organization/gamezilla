import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function openStory(page: Page, story: string): Promise<void> {
  await page.goto(
    `/iframe.html?id=screens-games-word-tiles-board--${story}&viewMode=story`
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (box === null) throw new Error('The element is not drawn');
  return box;
}

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}

function squaresInView(page: Page): Promise<{ across: number; down: number }> {
  return page
    .getByRole('region', { name: 'Scrollable word board' })
    .evaluate((board) => {
      const view = board.getBoundingClientRect();
      const across = new Set<number>();
      const down = new Set<number>();
      for (const square of board.querySelectorAll('[data-cell]')) {
        const box = square.getBoundingClientRect();
        if (box.left >= view.left - 1 && box.right <= view.right + 1)
          across.add(Math.round(box.left));
        if (box.top >= view.top - 1 && box.bottom <= view.bottom + 1)
          down.add(Math.round(box.top));
      }
      return { across: across.size, down: down.size };
    });
}

for (const [width, height, across] of [
  [568, 320, 5],
  [640, 360, 7],
  [667, 375, 7],
  [740, 340, 7],
  [844, 390, 15],
  [915, 330, 15],
  [915, 412, 15],
] as const) {
  test(`storybook integration: word-tiles sideways ${width}x${height} shows the board, the rack and the move together`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openStory(page, 'opening');
    const squares = await squaresInView(page);
    expect(squares.across).toBeGreaterThanOrEqual(across);
    expect(squares.down).toBeGreaterThanOrEqual(6);
    const stage = await boxOf(page.locator('[data-game-board]'));
    const board = await boxOf(
      page.getByRole('region', { name: 'Scrollable word board' })
    );
    expect(inside(board, stage)).toBe(true);
    for (const id of ['rack', 'submit', 'more']) {
      const part = await boxOf(page.getByTestId(`game-session-board-${id}`));
      expect(inside(part, stage), id).toBe(true);
      expect(part.x, id).toBeGreaterThanOrEqual(board.x + board.width);
    }
  });
}

const SMALL_AND_COMMON_PHONE = [
  { width: 640, height: 360 },
  { width: 844, height: 390 },
];

// regression: word-tiles-more-actions-below-the-edge
test('storybook integration: word-tiles sideways opens the other actions on the screen', async ({
  page,
}) => {
  for (const size of SMALL_AND_COMMON_PHONE) {
    await page.setViewportSize(size);
    await openStory(page, 'more-actions');
    expect(
      inside(
        await boxOf(page.getByRole('group', { name: 'More actions' })),
        await boxOf(page.locator('[data-game-board]'))
      ),
      `${size.width}x${size.height}`
    ).toBe(true);
  }
});

// regression: word-tiles-finished-board-tiny-sideways
test('storybook integration: word-tiles sideways keeps a finished board readable', async ({
  page,
}) => {
  for (const size of SMALL_AND_COMMON_PHONE) {
    await page.setViewportSize(size);
    await openStory(page, 'game-over');
    await page.getByTestId('game-result-close').click();
    const stage = await boxOf(page.locator('[data-game-board]'));
    const board = await boxOf(page.getByTestId('game-session-board'));
    expect(board.height, `${size.width}x${size.height}`).toBeGreaterThan(
      stage.height * 0.6
    );
    await expect(page.getByText('Final scoring')).toBeInViewport();
  }
});

// regression: word-tiles-puzzle-board-too-tall-sideways
for (const [width, height] of [
  [600, 360],
  [667, 375],
  [740, 360],
  [844, 390],
  [932, 430],
] as const) {
  test(`storybook integration: word-tiles sideways ${width}x${height} puzzle keeps the board and the rack on the screen`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(
      '/iframe.html?id=screens-games-word-tiles-puzzle--enlarged-blank&viewMode=story'
    );
    const root = page.locator('#storybook-root');
    await expect(root).toHaveAttribute('data-story-ready', 'true');
    await expect(root).not.toHaveAttribute('data-story-status', 'error');
    const board = await boxOf(
      page.getByRole('region', { name: 'Scrollable word board' })
    );
    const screen = { x: 0, y: 0, width, height };
    expect(inside(board, screen)).toBe(true);
    for (const id of ['target', 'rack', 'submit']) {
      const part = await boxOf(page.getByTestId(`word-tiles-puzzle-${id}`));
      expect(inside(part, screen), id).toBe(true);
      expect(part.x, id).toBeGreaterThanOrEqual(board.x + board.width);
    }
  });
}
