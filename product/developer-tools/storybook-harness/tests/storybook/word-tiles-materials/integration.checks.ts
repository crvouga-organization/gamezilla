import type { Locator } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

async function expectDrawnTiles(icon: Locator): Promise<void> {
  const art = icon.locator('svg[data-art="word-tiles"]');
  await expect(art.locator('text')).toHaveCount(0);
  await expect(art.locator('rect')).toHaveCount(3);
  await expect(art.locator('rect + path')).toHaveCount(3);
}

for (const width of [390, 1440]) {
  for (const story of [
    'screens-games-word-tiles-board--your-turn',
    'games-shared-game-tile--motifs',
    'games-word-tiles-artwork--row',
    'games-word-tiles-artwork--app-icon',
  ]) {
    test(`storybook integration: word-tiles materials ${story} ${width}`, async ({
      page,
    }, info) => {
      try {
        await verifyStoryScenario(page, story, {
          width,
          height: 900,
          suffix: `-${width}`,
          globals: { theme: 'dark' },
        });
        const root = page.locator('#storybook-root');
        if (story.includes('artwork')) {
          const icon = root.locator('[data-component="GameTile"]');
          await expect(icon).toBeVisible();
          await expect(icon).toHaveAttribute('aria-hidden', 'true');
          await expectDrawnTiles(icon);
          const cover = await icon.locator(':scope > span').evaluate((node) => {
            const paint = getComputedStyle(node, '::after');
            return {
              image: paint.backgroundImage,
              color: paint.backgroundColor,
            };
          });
          expect(cover).toEqual({ image: 'none', color: 'rgba(0, 0, 0, 0)' });
          await icon.screenshot({
            path: info.outputPath('word-tiles-icon.png'),
          });
        }
      } finally {
        await page.screenshot({
          path: info.outputPath('word-tiles-materials.png'),
          fullPage: true,
          animations: 'disabled',
        });
      }
    });
  }
}

// regression: nightly-word-tiles-artwork-svg-text
test('storybook integration: word-tiles artwork draws letters as paths', async ({
  page,
}) => {
  await verifyStoryScenario(page, 'games-word-tiles-artwork--row', {
    width: 390,
    height: 900,
    suffix: '',
    globals: { theme: 'dark' },
  });
  const icon = page.locator('[data-component="GameTile"]');
  await expect(icon).toBeVisible();
  await expectDrawnTiles(icon);
});

// regression: word-tiles-artwork-opaque-finish
test('storybook integration: word-tiles materials row artwork has no opaque cover', async ({
  page,
}) => {
  await verifyStoryScenario(page, 'games-word-tiles-artwork--row', {
    width: 390,
    height: 900,
    suffix: '',
    globals: { theme: 'dark' },
  });
  const cover = await page
    .locator('[data-component="GameTile"] > span')
    .evaluate((node) => {
      const paint = getComputedStyle(node, '::after');
      return { image: paint.backgroundImage, color: paint.backgroundColor };
    });
  expect(cover).toEqual({ image: 'none', color: 'rgba(0, 0, 0, 0)' });
});
