import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });

async function openReport(page: Page, story: string) {
  await page.goto(`/iframe.html?id=screens-games-${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true',
    { timeout: 15_000 }
  );
  await page.evaluate(() => document.fonts.ready);
  const report = page.getByTestId('companion-review-report');
  const slider = report.getByRole('slider', { name: 'Move through the game' });
  await expect(slider).toBeVisible();
  return { report, slider };
}

test('storybook integration: the Word Tiles report links keyboard and touch reads to the replay position', async ({
  page,
}) => {
  const { report, slider } = await openReport(
    page,
    'word-tiles-review--review-report'
  );
  await expect(report.getByText('Score 84–4')).toBeInViewport({ ratio: 1 });
  await expect(slider).toHaveAccessibleDescription(
    'Higher favors You. Lower favors Teal.'
  );
  await expect(slider).toHaveAttribute(
    'aria-valuetext',
    'Move 3 of 3, TRAINEES d10 60, Great, Score 84–4'
  );
  await slider.press('Home');
  await expect(report.getByText('Starting position')).toBeVisible();
  await expect(report.getByText('Score 84–4')).toHaveCount(0);
  await slider.press('ArrowRight');
  await expect(report.getByText('Score 24–0')).toBeVisible();
  await expect(report.getByText('You · ZOO g8 24 · Blunder')).toBeVisible();
  await page.setViewportSize({ width: 568, height: 320 });
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  if (!box) throw new Error('Missing chart');
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.touchscreen.tap(
    box.x + box.width * (2 / 3),
    box.y + box.height / 2
  );
  await expect(report.getByText('Score 24–4')).toBeVisible();
  await expect(report.getByText('Teal · ONE i9 4 · Mistake')).toBeVisible();
  await expect(slider).toHaveValue('2');
  await page.keyboard.press('Escape');
  await expect(report).toBeHidden();
  await expect(page.getByTestId('companion-review-line')).toContainText(
    'ONE i9 4'
  );
  await expect(
    page
      .getByTestId('game-history-review-move')
      .getByRole('img', { name: 'Teal' })
  ).toBeVisible();
  await expect(page.locator('[data-game-board]')).toBeInViewport({
    ratio: 0.99,
  });
});

test('storybook integration: a pending chess report does not borrow an earlier evaluation', async ({
  page,
}) => {
  const { report, slider } = await openReport(page, 'chess-review--reading');
  await expect(report.getByText('Review pending')).toBeVisible();
  await expect(slider).toHaveAttribute(
    'aria-valuetext',
    'Move 13 of 13, review pending'
  );
  await slider.press('Home');
  await slider.press('ArrowRight');
  await expect(report.getByText('Review pending')).toHaveCount(0);
  await expect(slider).toHaveAttribute('aria-valuetext', /^Move 1 of 13,/);
  await slider.press('End');
  await expect(report.getByText('Review pending')).toBeVisible();
  await expect(slider).toHaveAttribute(
    'aria-valuetext',
    'Move 13 of 13, review pending'
  );
});
