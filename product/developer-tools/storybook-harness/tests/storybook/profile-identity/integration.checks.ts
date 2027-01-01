// @io-wall-ok timers
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const profiles = [
  { story: 'social-first-run', handle: '@WisePuma650' },
  { story: 'long-name', handle: `@${'W'.repeat(32)}` },
] as const;

async function checkProfileHeader(page: Page, theme: 'light' | 'dark') {
  for (const { story, handle } of profiles) {
    await page.goto(
      `/iframe.html?id=screens-profile-tab--${story}&viewMode=story&globals=theme:${theme}`
    );
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true'
    );
    const card = page.locator('[data-component="ProfileIdentity"]');
    const name = card.getByRole('heading', { name: handle, exact: true });
    for (const width of [320, 390, 1194]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        await document.fonts.ready;
      });
      await expect(name).toBeVisible();
      const size = await name.evaluate((el) => ({
        height: el.getBoundingClientRect().height,
        line: Number.parseFloat(getComputedStyle(el).lineHeight),
        clipped:
          el.scrollWidth > el.clientWidth + 1 ||
          el.scrollHeight > el.clientHeight + 1,
      }));
      const where = `${handle} at ${width}px`;
      if (story === 'social-first-run')
        expect(size.height, where).toBeLessThanOrEqual(size.line + 1);
      expect(size.clipped, where).toBe(false);
      const frame = await card.evaluate((el) => ({
        width: el.clientWidth,
        overflow: el.scrollWidth - el.clientWidth,
      }));
      expect(frame.overflow, where).toBeLessThanOrEqual(1);
      const pet = card.locator('[data-component="Avatar"]');
      expect(
        await pet.evaluate((el) => el.getBoundingClientRect().width),
        where
      ).toBeGreaterThanOrEqual(Math.min(160, frame.width * 0.3));
      for (const button of await card.getByRole('button').all())
        await button.click({ trial: true });
    }
  }
}

// regression: profile-portrait-crowds-phone-handle
test('storybook integration: profile header keeps names and controls readable in light', async ({
  page,
}) => {
  await checkProfileHeader(page, 'light');
});

test('storybook integration: profile header keeps names and controls readable in dark', async ({
  page,
}) => {
  await checkProfileHeader(page, 'dark');
});
