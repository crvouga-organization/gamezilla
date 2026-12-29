import type { Locator, Page } from '@playwright/test';
import { expect } from '../../storybook/browser-test';

/** Reads the moves behind the board's "Moves" button and puts the list away again. */
export async function readMoveList<T>(
  page: Page,
  read: (record: Locator) => Promise<T>
): Promise<T> {
  const record = page.getByTestId('game-session-record');
  await expect(record).toHaveCount(0);
  await page.getByTestId('board-moves').click();
  await expect(record).toBeVisible();
  const result = await read(record);
  await page.keyboard.press('Escape');
  await expect(record).toHaveCount(0);
  return result;
}
