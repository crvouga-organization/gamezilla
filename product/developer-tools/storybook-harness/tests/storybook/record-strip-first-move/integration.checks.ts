import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { checkMoveMenu } from '../move-menu';

test.use({ video: 'retain-on-failure', trace: 'retain-on-failure' });

async function boardGeometry(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=screens-games-battleship-board--${story}&viewMode=story`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  return checkMoveMenu(page, story === 'opening' ? 0 : 8);
}

test('storybook integration: the phone board stays where it is from no moves to the first moves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const empty = await boardGeometry(page, 'opening');
  const played = await boardGeometry(page, 'your-turn');
  for (const { trigger, boardTop } of [empty, played]) {
    expect(trigger.y + trigger.height).toBeLessThanOrEqual(boardTop);
  }
  expect(
    Math.abs(played.trigger.height - empty.trigger.height)
  ).toBeLessThanOrEqual(1);
  expect(Math.abs(played.boardTop - empty.boardTop)).toBeLessThanOrEqual(1);
});
