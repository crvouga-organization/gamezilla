// @io-wall-ok timers
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const CHIP = '[data-component="GamePlayerChip"]';
const PHONES = [
  { width: 390, height: 757 },
  { width: 360, height: 740 },
  { width: 320, height: 568 },
];
const SCREENS = [...PHONES, { width: 1440, height: 900 }];

async function open(
  page: Page,
  story: string,
  size: { width: number; height: number }
): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

// regression: timed-seat-cuts-the-score
test('storybook integration: a clock leaves the whole score and rack count in view', async ({
  page,
}) => {
  for (const size of PHONES) {
    await open(page, 'screens-games-word-tiles-board-states--timed', size);
    const chips = page.locator(CHIP);
    for (const words of ['112', '120', '7 tiles'])
      await expect(
        chips.getByText(words, { exact: true }).first()
      ).toBeInViewport({ ratio: 1 });
    const badge = chips.getByText('7 tiles', { exact: true });
    const before = await badge.boundingBox();
    await chips.getByText('120', { exact: true }).evaluate((score) => {
      score.textContent = '9';
    });
    expect([size.width, await badge.boundingBox()]).toEqual([
      size.width,
      before,
    ]);
  }
});

// regression: name-jumps-when-a-player-goes-away
test('storybook integration: a seat makes room for Away without a jump', async ({
  page,
}) => {
  for (const size of SCREENS) {
    await open(page, 'screens-game-sessions-stage--opponent-away', size);
    const jumps = await page.evaluate(async (chip) => {
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      const facts = document
        .querySelector(chip)
        ?.querySelector('[class*="chipFacts"]');
      const away = document.querySelector('[data-component="GamePlayerState"]');
      if (!facts || !away) throw new Error('Missing seats');
      const seen: number[] = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          if ('value' in entry) seen.push(Number(entry.value));
      }).observe({ type: 'layout-shift' });
      facts.append(away.cloneNode(true));
      facts.setAttribute('data-has-facts', 'true');
      await frame();
      await frame();
      await frame();
      return seen;
    }, CHIP);
    expect([size.width, jumps]).toEqual([size.width, []]);
  }
});
