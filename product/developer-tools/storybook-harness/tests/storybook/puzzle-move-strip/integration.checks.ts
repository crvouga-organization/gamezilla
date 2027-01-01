import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { openChessStory } from '../chess/evidence';

test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });

test('storybook integration: the move strip keeps both jump controls beside a full-height scrolling row', async ({
  page,
}) => {
  await openChessStory(page, 'layouts-movestrip--states');
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const first = button('e4');
  const last = button('Nf6');
  expect((await first.boundingBox())?.width).toBeGreaterThanOrEqual(44);
  expect((await first.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await button('Jump to end').tap();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await button('Jump to start').tap();
  await expect(first).toBeInViewport({ ratio: 0.99 });
  await button('e5').tap();
  await expect(button('e5')).toHaveAttribute('aria-pressed', 'true');
});

async function openLine(page: Page, story: string, boardId: string) {
  await openChessStory(page, story);
  const board = page.getByTestId(boardId);
  const strip = page.getByTestId('puzzle-feed-move-history');
  const moves = strip.getByRole('button');
  await expect(moves).toHaveCount(6);
  const stage = page
    .locator('[data-component="GameStageStrip"]')
    .filter({ has: strip });
  await expect(stage).toBeVisible();
  const height = (await stage.boundingBox())?.height;
  await strip.evaluate((node) => node.removeAttribute('data-component'));
  expect((await stage.boundingBox())?.height).toBe(height);
  expect(height).toBeGreaterThanOrEqual(44);
  for (const move of await moves.all()) {
    const box = await move.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  const original = await board.boundingBox();
  expect(original?.width).toBeGreaterThanOrEqual(300);
  await expect(board).toBeInViewport({ ratio: 0.99 });
  await expect(moves.last()).toHaveAttribute('aria-pressed', 'true');
  await expect(moves.last()).toBeInViewport({ ratio: 0.99 });
  await strip.locator('[data-component="ScrollView"]').focus();
  await page.keyboard.press('Tab');
  await expect(moves.first()).toBeFocused();
  await expect(moves.first()).toBeInViewport({ ratio: 0.99 });
  expect(
    await moves.first().evaluate((move) => {
      const style = getComputedStyle(move);
      const width = Number.parseFloat(style.outlineWidth);
      return (
        move.matches(':focus-visible') &&
        width > 0 &&
        Number.parseFloat(style.outlineOffset) <= -width
      );
    })
  ).toBe(true);
  return { moves, board, original };
}

test('storybook integration: 320px puzzle results accept keyboard and edge taps without moving the board', async ({
  page,
}) => {
  const { moves, board, original } = await openLine(
    page,
    'screens-puzzle-feed-result--solved-with-stars',
    'puzzle-feed-board'
  );
  await page.keyboard.press('Enter');
  await expect(moves.first()).toHaveAttribute('aria-pressed', 'true');
  await moves.nth(1).tap({ position: { x: 12, y: 3 } });
  await expect(moves.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('puzzle-feed-summary-next')).toBeInViewport({
    ratio: 0.99,
  });
  expect(await board.boundingBox()).toEqual(original);
});

test('storybook integration: 320px puzzle review restores the selected move after focus leaves the line', async ({
  page,
}) => {
  const { moves, board, original } = await openLine(
    page,
    'screens-puzzle-feed-review-session--at-the-end',
    'puzzle-feed-review-board'
  );
  const back = page.getByTestId('puzzle-feed-move-nav-back');
  await expect(back).toBeInViewport({ ratio: 0.99 });
  await back.focus();
  await expect(moves.last()).toBeInViewport({ ratio: 0.99 });
  expect(await board.boundingBox()).toEqual(original);
});
