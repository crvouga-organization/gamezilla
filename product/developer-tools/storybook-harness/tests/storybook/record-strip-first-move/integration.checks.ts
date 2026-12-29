import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { readMoveList } from '../move-list';

async function boardTop(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=screens-games-battleship-board--${story}&viewMode=story`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const board = await page.getByTestId('game-session-board').boundingBox();
  if (!board) throw new Error(`Missing the board of ${story}`);
  return board.y;
}

test('storybook integration: the phone board stays where it is from no moves to the first moves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const empty = await boardTop(page, 'opening');
  await readMoveList(page, (record) =>
    expect(record).toContainText('No moves yet.')
  );
  const played = await boardTop(page, 'your-turn');
  await readMoveList(page, async (record) => {
    await expect(record).not.toContainText('No moves yet.');
    await expect(
      record.locator('[data-testid^="game-session-review-move-"]').first()
    ).toBeVisible();
  });
  expect(Math.abs(played - empty)).toBeLessThanOrEqual(1);
});
