import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { splitWords } from '../text-on-phones/readings';

test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });

async function enlargeText(page: Page, factor: number) {
  await page.addInitScript((scale) => {
    document.addEventListener('DOMContentLoaded', () => {
      const root = document.documentElement;
      const style = getComputedStyle(root);
      for (const name of Array.from(style)) {
        if (!/^--ui-(font-size|leading)-/.test(name)) continue;
        const size = Number.parseFloat(style.getPropertyValue(name));
        if (size)
          root.style.setProperty(name, `${size * scale}px`, 'important');
      }
    });
  }, factor);
}

async function show(page: Page, story: string) {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function readable(text: Locator) {
  await expect(text.first()).toBeVisible();
  expect(await text.evaluateAll(splitWords)).toEqual([]);
  const clipped = await text.evaluateAll((labels) =>
    labels
      .filter(
        (label) =>
          label.scrollWidth > label.clientWidth + 1 ||
          label.scrollHeight > label.clientHeight + 1
      )
      .map((label) => label.textContent)
  );
  expect(clipped).toEqual([]);
}

async function checkInbox(page: Page, scale: number) {
  await show(page, 'screens-notifications-inbox--archived');
  const bar = page.locator('[data-component="AppTabBar"]');
  const labels = bar.locator('[data-slot="label"] > span');
  await expect(labels).toHaveText([
    'Spaces',
    'Search',
    'Notifications',
    'Profile',
  ]);
  await expect(labels.first()).toHaveCSS('font-size', `${12 * scale}px`);
  await expect(bar.locator('[aria-current="page"]')).toHaveText(
    'Notifications'
  );
  await expect(bar).toBeInViewport({ ratio: 1 });
  const overflow = await bar
    .getByRole('navigation')
    .evaluate((nav) => nav.scrollWidth - nav.clientWidth);
  expect(overflow).toBe(0);
  await readable(labels);
  const heading = page.getByRole('heading', {
    name: 'Notifications',
    level: 1,
  });
  await expect(heading).toBeInViewport({ ratio: 1 });
  await readable(heading);
}

async function checkKeyboard(page: Page) {
  await show(page, 'screens-search-people--with-minimized-space');
  const search = page.getByRole('searchbox');
  await search.tap();
  for (const height of [320, 640]) {
    await page.setViewportSize({ width: 320, height });
    await expect(search).toBeFocused();
    await expect(search).toBeInViewport({ ratio: 0.99 });
    await expect
      .poll(() =>
        search.evaluate((field) => {
          const rect = field.getBoundingClientRect();
          const x = rect.left + rect.width / 2;
          return [rect.top + 1, rect.bottom - 1].every(
            (y) => document.elementFromPoint(x, y) === field
          );
        })
      )
      .toBe(true);
    await expect(page.getByTestId('space-miniplayer')).toBeInViewport({
      ratio: 0.99,
    });
    await expect(page.locator('[data-component="AppTabBar"]')).toBeInViewport({
      ratio: 1,
    });
  }
}

for (const scale of [1.5, 2]) {
  test.describe(`phone text at ${scale * 100}%`, () => {
    test.beforeEach(async ({ page }) => enlargeText(page, scale));

    test('storybook integration: the inbox and all four destinations are legible', async ({
      page,
    }) => checkInbox(page, scale));

    test('storybook integration: the title fits beside or below Back and actions', async ({
      page,
    }) => {
      for (const [story, name, width] of [
        ['screens-profile-avatar--ready', 'Dinosaur studio', 320],
        [
          'screens-privacy--deletion-confirmed',
          'Account deletion receipt',
          320,
        ],
        ['screens-friends-list--populated', 'Friends', 390],
      ] as const) {
        await page.setViewportSize({ width, height: 640 });
        await show(page, story);
        const title = page.getByRole('heading', { name, level: 1 });
        await expect(title).toBeInViewport({ ratio: 1 });
        await readable(title);
        await expect(page.getByTestId('nav-back')).toBeInViewport({ ratio: 1 });
      }
    });

    test('storybook integration: link labels, status and device dates fit', async ({
      page,
    }) => {
      await show(page, 'screens-settings-index--default');
      const link = page.getByRole('link', { name: /Connection status/ });
      await readable(link.getByText('Connection status'));
      await readable(link.getByText('Online'));
      await show(page, 'screens-account-devices--long-names');
      await readable(page.getByText(/^Signed in until /));
      await readable(page.getByText(/^Last active /));
    });

    test('storybook integration: Search stays reachable above a game and the tab bar as the keyboard opens', async ({
      page,
    }) => checkKeyboard(page));
  });
}
