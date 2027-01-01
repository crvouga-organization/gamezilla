import type { Locator } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function rowPosition(link: Locator) {
  return link.evaluate((element) => {
    const scroller = element.closest('[data-component="ScreenBodyScroll"]');
    if (!scroller) throw new Error('Missing profile scrollport');
    return Math.round(
      element.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    );
  });
}

for (const profile of ['friends-user', 'profile-tab']) {
  // regression: inline-list-loses-rows-when-the-screen-changes-scrollports
  test(`storybook integration: ${profile} keeps a focused friend in place across both breakpoints`, async ({
    page,
  }) => {
    const height = 600;
    await page.setViewportSize({ width: 390, height });
    await page.goto(
      `/iframe.html?id=screens-${profile}--social-friends-tab&viewMode=story`
    );
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true'
    );
    await page.evaluate(() => document.fonts.ready);
    const list = page.locator('[data-component="InlineVirtualList"]');
    await list.evaluate((element) => {
      element.scrollIntoView({ block: 'start' });
    });
    const friend = list.getByRole('link', { name: /priya_k/ });
    await friend.focus();
    await expect(friend).toBeInViewport();
    const position = await rowPosition(friend);
    const count = await list.getByRole('listitem').count();
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height });
      const mode = width === 1440 ? 'wide' : 'compact';
      await expect(
        page.locator(`[data-mode="${mode}"] [data-component="InlineVirtualList"]`)
      ).toBeVisible();
      await expect(list.getByRole('listitem')).toHaveCount(count);
      await expect(friend).toBeFocused();
      await expect(friend).toBeInViewport();
      await expect
        .poll(async () => Math.abs((await rowPosition(friend)) - position))
        .toBeLessThanOrEqual(2);
    }
  });
}
