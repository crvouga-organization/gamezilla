import type { Page } from '@playwright/test';

function routeKey(previous: number | undefined, current: number | undefined) {
  if (current === undefined || previous === undefined)
    throw new Error('Missing deterministic route cell');
  const keys: Record<number, string> = {
    1: 'ArrowRight',
    '-1': 'ArrowLeft',
    5: 'ArrowDown',
    '-5': 'ArrowUp',
  };
  const key = keys[current - previous];
  if (key === undefined)
    throw new Error('Non-adjacent deterministic route cells');
  return key;
}

export async function solveFivePairs(page: Page) {
  for (const path of [
    [0, 1, 2, 3, 8, 13],
    [4, 9, 14, 19, 18],
    [5, 6, 7, 12, 17],
    [10, 11, 16],
    [15, 20, 21, 22, 23, 24],
  ]) {
    await page.getByTestId(`numberlink-board-cell-${path[0]}`).focus();
    await page.keyboard.press('Enter');
    for (let index = 1; index < path.length; index++) {
      await page.keyboard.press(routeKey(path[index - 1], path[index]));
    }
    await page.keyboard.press('Enter');
  }
}
