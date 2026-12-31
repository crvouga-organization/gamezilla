import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
];

async function openPassing(page: Page): Promise<void> {
  await page.goto(
    '/iframe.html?id=screens-games-hearts-board--passing&viewMode=story'
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

function outOfReach(page: Page): Promise<string[]> {
  return page.locator('[data-game-board]').evaluate((room) => {
    const view = room.getBoundingClientRect();
    const parts = [
      ...room.querySelectorAll(
        '[data-testid^="game-session-board-card-"], [data-testid="game-session-board-pass"]'
      ),
    ];
    if (parts.length !== 14)
      throw new Error(`Expected 13 cards and Pass, found ${parts.length}`);
    return parts
      .filter((part) => {
        const box = part.getBoundingClientRect();
        return box.top < view.top - 1 || box.bottom > view.bottom + 1;
      })
      .map((part) => part.getAttribute('data-testid') ?? '');
  });
}

test('storybook integration: every Hearts card and Pass stay in reach when the phone is turned while passing', async ({
  page,
}) => {
  for (const phone of PHONES) {
    const turned = { width: phone.height, height: phone.width };
    await page.setViewportSize(phone);
    await openPassing(page);
    await page.setViewportSize(turned);
    await expect
      .poll(() => outOfReach(page), {
        message: `turned from ${phone.width}x${phone.height}`,
        timeout: 3000,
      })
      .toEqual([]);
  }
});
