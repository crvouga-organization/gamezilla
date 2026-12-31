import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function openStory(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story&globals=theme:dark`);
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
  await page.evaluate(() => document.fonts.ready);
}

test('storybook integration: compact hit targets never create stray vertical scrollbars', async ({
  page,
}) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 701, height: 1198 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await openStory(page, 'screens-games-numberlink-catalog--check-paths');
    const stageInfo = page.locator('[data-game-information]');
    await expect(stageInfo).toBeVisible();
    await expect
      .poll(() =>
        stageInfo.evaluate((el) => ({
          vertical: el.scrollHeight - el.clientHeight,
          horizontal: el.scrollWidth - el.clientWidth,
        }))
      )
      .toEqual({ vertical: 0, horizontal: 0 });

    for (const story of [
      'product-bug-report-surface--opened',
      'product-bug-report-surface--ready-to-send',
    ]) {
      await openStory(page, story);
      const pinpoint = page.getByTestId('bug-report-pick-elements');
      await expect(pinpoint).toBeVisible();
      await expect
        .poll(() =>
          pinpoint.evaluate((button) => {
            const strip = button.parentElement;
            if (!strip) throw new Error('Missing media actions strip');
            const style = getComputedStyle(strip);
            return {
              wrap: style.flexWrap,
              overflowY: style.overflowY,
              horizontal: strip.scrollWidth - strip.clientWidth,
              vertical: strip.scrollHeight - strip.clientHeight,
            };
          })
        )
        .toEqual({
          wrap: 'wrap',
          overflowY: 'visible',
          horizontal: 0,
          vertical: 0,
        });
    }
  }
});

test('storybook integration: hitTarget layout containment preserves the 44px hit area', async ({
  page,
}) => {
  await page.setViewportSize({ width: 701, height: 1198 });
  await openStory(page, 'components-inputs-button--states');
  const small = page
    .locator('#storybook-root button[data-size="sm"]:not(:disabled)')
    .first();
  await expect(small).toBeVisible();
  const hit = await small.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const above = document.elementFromPoint(x, rect.top - 3);
    const below = document.elementFromPoint(x, rect.bottom + 3);
    return {
      height: Math.round(rect.height),
      hitsAbove: above === button || button.contains(above),
      hitsBelow: below === button || button.contains(below),
    };
  });
  expect(hit).toEqual({
    height: 36,
    hitsAbove: true,
    hitsBelow: true,
  });
});
