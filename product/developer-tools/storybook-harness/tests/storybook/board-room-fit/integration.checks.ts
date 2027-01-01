// @io-wall-ok timers
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function expectFilled(page: Page, axis: 'width' | 'height') {
  const board = page.locator('[data-game-board]');
  await expect
    .poll(() =>
      board.evaluate((surface, dimension) => {
        const room = surface.getBoundingClientRect();
        const drawing = surface
          .querySelector('[data-board-drawing]')
          ?.getBoundingClientRect();
        if (!drawing || drawing.width < 1 || drawing.height < 1) return false;
        return (
          Math.abs(drawing[dimension] - room[dimension]) <= 1 &&
          drawing.left >= room.left - 1 &&
          drawing.right <= room.right + 1 &&
          drawing.top >= room.top - 1 &&
          drawing.bottom <= room.bottom + 1
        );
      }, axis)
    )
    .toBe(true);
  const drift = await board.evaluate(async (surface) => {
    const widths: number[] = [];
    for (let frame = 0; frame < 12; frame++) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      );
      const drawing = surface.querySelector('[data-board-drawing]');
      if (!drawing) throw new Error('Board disappeared during resize');
      widths.push(drawing.getBoundingClientRect().width);
    }
    return Math.max(...widths) - Math.min(...widths);
  });
  expect(drift).toBeLessThanOrEqual(1);
}

for (const motion of ['reduce', 'no-preference'] as const) {
  test.describe(`board room after resize with ${motion} motion`, () => {
    test.use({ viewport: { width: 320, height: 568 } });

    for (const story of [
      'screens-games-connect-four-board--your-turn',
      'screens-matchmaking-result--after-the-game',
    ]) {
      test(`a single resize uses the available space in ${story}`, async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: motion });
        await page.goto(`/iframe.html?id=${story}&viewMode=story`);
        await expect(page.locator('#storybook-root')).toHaveAttribute(
          'data-story-ready',
          'true'
        );
        await page.evaluate(() => document.fonts.ready);
        await expectFilled(page, 'height');
        await page.setViewportSize({ width: 768, height: 1024 });
        await expectFilled(page, 'width');
        await page.setViewportSize({ width: 844, height: 390 });
        await expectFilled(page, 'height');
        await page.setViewportSize({ width: 320, height: 568 });
        await expectFilled(page, 'height');
      });
    }
  });
}
