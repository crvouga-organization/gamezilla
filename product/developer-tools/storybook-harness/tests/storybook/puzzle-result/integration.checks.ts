import type { Locator } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { openChessStory } from '../chess/evidence';
import { expectControlLabelsToFit } from '../geometry-check';

test.use({ hasTouch: true, viewport: { width: 568, height: 320 } });

async function expectWholeButtons(buttons: Locator, count: number) {
  await expect(buttons).toHaveCount(count);
  for (const button of await buttons.all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
    const exposed = await button.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const owns = (left: number, top: number) =>
        element.contains(document.elementFromPoint(left, top));
      return (
        box.width >= 44 &&
        box.height >= 44 &&
        owns(box.left + 1, y) &&
        owns(box.right - 1, y) &&
        owns(x, box.top + 1) &&
        owns(x, box.bottom - 1)
      );
    });
    expect(exposed, button.toString()).toBe(true);
  }
}

test('storybook integration: the compact puzzle rating clears the streak even with a provisional marker', async ({
  page,
}) => {
  await openChessStory(page, 'screens-puzzle-feed-result--provisional');
  const rating = page.getByTestId('puzzle-feed-summary-rating');
  const delta = page.getByTestId('puzzle-feed-summary-delta');
  const streak = page.locator('[data-game-facts] [data-component="Badge"]');
  await expect(rating).toHaveText('1516?');
  await expect(rating).toBeInViewport({ ratio: 1 });
  await expect(streak).toHaveText('3 streak');
  await expect(streak).toBeInViewport({ ratio: 1 });
  await expect(delta).toHaveText('+16');
  await expect(delta).toBeInViewport({ ratio: 1 });
  expect(
    await delta.evaluate((node) => node.getBoundingClientRect().right)
  ).toBeLessThan(
    await streak.evaluate((node) => node.getBoundingClientRect().left)
  );
  await expectControlLabelsToFit(page);
});

for (const result of ['solved-with-stars', 'failed']) {
  test(`storybook integration: puzzle review commands stay reachable after resizing a ${result} result`, async ({
    page,
  }) => {
    await openChessStory(page, `screens-puzzle-feed-result--${result}`);
    const commands = page
      .locator('[data-game-slot="controls"]')
      .getByRole('button');
    await expectWholeButtons(commands, 5);
    await page.setViewportSize({ width: 320, height: 568 });
    await expectWholeButtons(commands, 3);
    await expectControlLabelsToFit(page);
    await page.getByRole('button', { name: 'More', exact: true }).tap();
    await page.getByRole('button', { name: 'Previous move' }).tap();
    await expect(page.getByTestId('puzzle-feed-move-ply-4')).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    await page.setViewportSize({ width: 915, height: 560 });
    const steps = page.locator(
      '[data-game-slot="history"] button[data-testid^="puzzle-feed-move-nav-"]'
    );
    await expectWholeButtons(steps, 4);
    await expectWholeButtons(commands, 3);
    await expectControlLabelsToFit(page);
    await page.getByRole('button', { name: 'Next move' }).tap();
    await expect(page.getByTestId('puzzle-feed-move-ply-5')).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    for (const width of [390, 448]) {
      await page.setViewportSize({ width, height: 600 });
      await expectWholeButtons(commands, 5);
      await expectControlLabelsToFit(page);
    }
  });
}
