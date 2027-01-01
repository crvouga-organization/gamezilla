import { expect, test } from '../../../storybook/browser-test';
import {
  capture,
  expectConnectedPairs,
  openBoard,
  openStory,
  touchPath,
} from '../numberlink-board/evidence';

test.use({ viewport: { width: 390, height: 844 } });

const STORY = 'screens-games-numberlink-catalog';

const ROUTES = [
  [0, 1, 2, 3],
  [4, 9, 14, 19, 24, 23, 22, 21, 20, 15, 10, 11, 12],
  [5, 6, 7, 8],
  [13, 18, 17, 16],
];

function routeKey(previous: number, current: number): string {
  const keys: Readonly<Record<number, string>> = {
    1: 'ArrowRight',
    [-1]: 'ArrowLeft',
    5: 'ArrowDown',
    [-5]: 'ArrowUp',
  };
  const key = keys[current - previous];
  if (key === undefined) throw new Error('Route cells must be neighbors');
  return key;
}

test.describe('Numberlink path practice', () => {
  test.use({ hasTouch: true });

  test('storybook integration: practice a saved Numberlink route by key and touch', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openStory(page, `${STORY}--review-paths`);
    const summary = page.getByTestId('game-result-close');
    if (await summary.isVisible()) await summary.click();
    await page.getByRole('button', { name: 'Review paths' }).click();
    const dialog = page.getByRole('dialog', { name: 'Your solution' });
    const button = (name: string) => dialog.getByRole('button', { name });
    const practice = button('Practice this path');
    await expect(practice).toBeDisabled();
    await button('Next path').click();
    await practice.click();
    const board = dialog.getByTestId('numberlink-board');
    await board.scrollIntoViewIfNeeded();
    await expect(board).toBeInViewport({ ratio: 1 });
    const origin = dialog.getByTestId('numberlink-board-cell-0');
    await expect(origin).toBeFocused();
    for (const key of [
      'Enter',
      'ArrowRight',
      'ArrowRight',
      'ArrowRight',
      'Enter',
    ])
      await page.keyboard.press(key);
    const status = dialog.getByRole('status');
    await expect(status).toContainText('Pair 1 complete');
    await button('Try again').tap();
    await expect(status).toContainText('Redraw pair 1');
    await expect(origin).toBeFocused();
    await button('Back to review').tap();
    await expect(practice).toBeFocused();
    await expect(status).toContainText('Path 1 of 4');
    await button('Next path').tap();
    await practice.tap();
    await expect(dialog.getByTestId('numberlink-board-cell-4')).toBeFocused();
    await page.setViewportSize({ width: 568, height: 320 });
    await board.scrollIntoViewIfNeeded();
    await expect(board).toBeInViewport({ ratio: 1 });
    const route = ROUTES[1];
    if (!route) throw new Error('Missing second practice path');
    await touchPath(page, route, dialog);
    await expect(status).toContainText('Pair 2 complete');
    await button('Back to review').tap();
    await expect(status).toContainText('Path 2 of 4');
    await dialog.getByTestId('numberlink-review-close').tap();
    await expect(dialog).toBeHidden();
    await expectConnectedPairs(page, ROUTES.length);
  });
});

test('storybook integration: play the Numberlink catalog from First threads', async ({
  page,
}, info) => {
  await openBoard(page, `${STORY}--first-threads`);
  await expect(
    page.getByText('First threads 9', { exact: true }).first()
  ).toBeVisible();
  await capture(page, info, 'numberlink-catalog-start');
  for (const [start, ...steps] of ROUTES) {
    await page.getByTestId(`numberlink-board-cell-${start}`).focus();
    await page.keyboard.press('Enter');
    let previous = start ?? 0;
    for (const step of steps) {
      await page.keyboard.press(routeKey(previous, step));
      previous = step;
    }
    await page.keyboard.press('Enter');
  }
  await expectConnectedPairs(page, ROUTES.length);
  await capture(page, info, 'numberlink-catalog-solved');
  await page.getByTestId('content-open-progress').click();
  await expect(page.getByTestId('puzzle-attempt-pack-place')).toHaveText(
    'Puzzle 9 of 32 in First threads'
  );
  await expect(page.getByTestId('content-next-puzzle')).toHaveText(
    'Next puzzle: First threads 10'
  );
  await capture(page, info, 'numberlink-catalog-pack');
});

for (const [story, name] of [
  ['marathon', 'numberlink-catalog-marathon'],
  ['marathon-solved', 'numberlink-catalog-marathon-solved'],
  ['open-fields-solved', 'numberlink-catalog-open-fields-solved'],
] as const)
  test(`storybook integration: Numberlink catalog ${story} fits a phone`, async ({
    page,
  }, info) => {
    await openBoard(page, `${STORY}--${story}`);
    const board = page.getByTestId('numberlink-board');
    await expect(board).toBeVisible();
    const box = await board.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(390);
    if (story.endsWith('solved'))
      await expect(
        page
          .locator(
            '[data-testid^="numberlink-board-cell-"][data-connected="true"]'
          )
          .first()
      ).toBeVisible();
    await capture(page, info, name);
  });
