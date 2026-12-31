import type { Page } from '@playwright/test';
import { expect } from '../../storybook/browser-test';

export async function openMoveMenu(page: Page) {
  const button = page.getByTestId('board-moves');
  const record = page.getByTestId('game-session-record');
  const board = page.getByTestId('game-session-board');
  await expect(button).toBeInViewport({ ratio: 1 });
  await expect(board).toBeVisible();
  const bounds = await board.boundingBox();
  const trigger = await button.boundingBox();
  if (!bounds || !trigger) throw new Error('Missing board or move menu');
  await expect(record).toHaveCount(0);
  await button.click();
  await expect(record).toBeVisible();
  await expect(record).toBeInViewport({ ratio: 1 });
  expect(await board.boundingBox()).toEqual(bounds);
  return { board, bounds, trigger, record };
}

export async function checkMoveMenu(page: Page, count: number) {
  const { board, bounds, trigger, record } = await openMoveMenu(page);
  await expect(
    record.locator('[data-testid^="game-session-review-move-"]')
  ).toHaveCount(count);
  if (count === 0) await expect(record).toContainText('No moves yet.');
  else await expect(record).not.toContainText('No moves yet.');
  await page.keyboard.press('Escape');
  await expect(record).toHaveCount(0);
  expect(await board.boundingBox()).toEqual(bounds);
  return { boardTop: bounds.y, trigger };
}
