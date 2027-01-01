import { expect, test } from '../../../storybook/browser-test';
import { openChessStory } from '../chess/evidence';

test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });

for (const [story, boardId] of [
  ['screens-puzzle-feed-result--solved-with-stars', 'puzzle-feed-board'],
  ['screens-puzzle-feed-review-session--at-the-end', 'puzzle-feed-review-board'],
] as const) {
  test(`storybook integration: 320px move targets in ${story} keep the board and actions in view`, async ({
    page,
  }) => {
    await openChessStory(page, story);
    const board = page.getByTestId(boardId);
    const strip = page.getByTestId('puzzle-feed-move-history');
    const moves = strip.getByRole('button');
    await expect(moves).toHaveCount(6);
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
    await page.keyboard.press('Enter');
    await expect(moves.first()).toHaveAttribute('aria-pressed', 'true');
    await moves.nth(1).tap({ position: { x: 12, y: 3 } });
    await expect(moves.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('puzzle-feed-move-nav-forward')).toBeInViewport({
      ratio: 0.99,
    });
    expect(await board.boundingBox()).toEqual(original);
  });
}
