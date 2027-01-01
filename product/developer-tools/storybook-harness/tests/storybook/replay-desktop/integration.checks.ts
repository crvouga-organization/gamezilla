import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function openReview(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(
    '/iframe.html?id=screens-games-battleship-review--recorded-game&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function expectReplayControls(page: Page) {
  const players = page.getByTestId('game-history-review-players');
  const names = players.locator('[data-chip-name]');
  await expect(names).toHaveCount(2);
  for (const name of await names.all()) {
    await expect(name).toBeInViewport({ ratio: 0.99 });
    expect(
      await name.evaluate((node) => node.scrollWidth <= node.clientWidth)
    ).toBe(true);
  }
  for (const id of ['first', 'forward', 'last']) {
    await expect(page.getByTestId(`game-history-review-${id}`)).toBeInViewport({
      ratio: 0.99,
    });
  }
  await expect(page.getByTestId('companion-review-open')).toBeInViewport({
    ratio: 0.99,
  });
}

async function expectShips(page: Page, blue: string, red: string) {
  const counts = page
    .getByTestId('game-history-review-players')
    .locator('[data-component="GameSeatStat"]');
  await expect(counts).toHaveCount(2);
  await expect(counts.first()).toHaveAttribute('data-value', blue);
  await expect(counts.last()).toHaveAttribute('data-value', red);
  for (const count of await counts.all()) {
    await expect(count).toBeInViewport({ ratio: 0.99 });
  }
}

test('storybook integration: a desktop replay keeps both accuracy scores, players and seek controls in view', async ({
  page,
}) => {
  await openReview(page, 1280, 720);
  const report = page.locator('[data-companion-figures] thead');
  await expect(report).toContainText('Estimated accuracy');
  await expect(report).toBeInViewport({ ratio: 0.99 });
  await expectReplayControls(page);
  await expectShips(page, '5', '4');
  await page.getByTestId('game-history-review-first').press('Enter');
  const selected = page.getByTestId('game-history-review-move');
  await expect(selected).toContainText('Start');
  await expectShips(page, '5', '5');
  await page.getByTestId('game-history-review-forward').press('Enter');
  await expect(selected).toContainText('Move 1 of');
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(report).toBeInViewport({ ratio: 0.99 });
  await expectReplayControls(page);
  await page.getByTestId('game-history-review-last').press('Enter');
  await expectShips(page, '5', '0');
  await expectReplayControls(page);
  await page.setViewportSize({ width: 1024, height: 600 });
  await expectReplayControls(page);
  await expectShips(page, '5', '0');
  await page.getByTestId('game-history-review-back').press('Enter');
  await expectShips(page, '5', '1');
});

test('storybook integration: a short replay keeps both names and scores readable at 200% text', async ({
  page,
}) => {
  await page.addInitScript(() => {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        document.documentElement.style.fontSize = '200%';
      },
      { once: true }
    );
  });
  await openReview(page, 1024, 650);
  await page.getByTestId('game-history-review-last').press('Enter');
  for (const [width, height] of [
    [1024, 650],
    [1280, 720],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectReplayControls(page);
    await expectShips(page, '5', '0');
    await expect(
      page.locator(
        '[data-component="CompanionLine"] [data-component="SpeakingAvatar"]'
      )
    ).toBeInViewport({ ratio: 0.99 });
  }
  await page.getByTestId('game-history-review-back').press('Enter');
  await expectShips(page, '5', '1');
});

test('storybook integration: on a shorter desktop the full report opens without losing the selected move', async ({
  page,
}) => {
  await openReview(page, 1280, 660);
  await expectReplayControls(page);
  const selected = page.getByTestId('game-history-review-move');
  await expect(selected).toContainText('Move 12 of');
  await page.getByTestId('companion-review-open').press('Enter');
  const dialog = page.getByTestId('companion-review-report');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Estimated accuracy')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(selected).toContainText('Move 12 of');
});
