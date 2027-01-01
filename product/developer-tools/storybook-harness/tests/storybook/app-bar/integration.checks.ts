import { contrastRatio, parseColor } from '@platform/ui-shared/contrast';
import type { Locator } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function expectUnclipped(control: Locator) {
  await expect(control).toBeVisible();
  expect(
    await control.evaluate((element) => {
      const box = element.getBoundingClientRect();
      let left = 0;
      let top = 0;
      let right = window.innerWidth;
      let bottom = window.innerHeight;
      let parent = element.parentElement;
      for (let depth = 0; depth < 10000; depth++) {
        if (!parent) break;
        const style = getComputedStyle(parent);
        const bounds = parent.getBoundingClientRect();
        if (style.overflowX !== 'visible') {
          left = Math.max(left, bounds.left + parent.clientLeft);
          right = Math.min(
            right,
            bounds.left + parent.clientLeft + parent.clientWidth
          );
        }
        if (style.overflowY !== 'visible') {
          top = Math.max(top, bounds.top + parent.clientTop);
          bottom = Math.min(
            bottom,
            bounds.top + parent.clientTop + parent.clientHeight
          );
        }
        parent = parent.parentElement;
      }
      return (
        box.left >= left &&
        box.right <= right &&
        box.top >= top &&
        box.bottom <= bottom
      );
    })
  ).toBe(true);
}

async function expectFullLabels(navigation: Locator) {
  const labels = navigation.locator('[data-slot="label"]');
  await expect(labels).toHaveCount(4);
  const clipped = await labels.evaluateAll(async (elements) => {
    await document.fonts.ready;
    return elements.flatMap((element) => {
      const text = element.firstElementChild ?? element;
      return text.scrollWidth > text.clientWidth ? [text.textContent] : [];
    });
  });
  expect(clipped).toEqual([]);
}

for (const width of [320, 360, 390]) {
  test(`storybook integration: all four destinations fit at ${width}px with unread notifications`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 568 });
    await page.goto(
      '/iframe.html?id=screens-shell-tab-bar--many-unread-notifications&viewMode=story'
    );
    const nav = page.getByRole('navigation', { name: 'Navigation' });
    await expectFullLabels(nav);
    await expectUnclipped(
      nav.getByRole('button', { name: '99+ Notifications, unread' })
    );
  });
}

for (const state of [
  'spaces-current',
  'search-current',
  'notifications-current',
  'profile-current',
  'select-profile',
  'live-space',
]) {
  for (const width of [1024, 1440]) {
    test(`storybook integration: app bar ${state} exposes every navigation control at supported width ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(
        `/iframe.html?id=screens-shell-app-bar--${state}&viewMode=story`
      );
      await expect(page.locator('#storybook-root')).toHaveAttribute(
        'data-story-ready',
        'true'
      );
      const navigation = page.getByRole('navigation', { name: 'Navigation' });
      await expect(navigation.getByRole('button')).toHaveCount(4);
      await expectFullLabels(navigation);
      for (const name of ['Spaces', 'Search', 'Notifications', 'Profile']) {
        await expectUnclipped(
          navigation.getByRole('button', { name, exact: true })
        );
      }
      await expectUnclipped(
        page.getByRole('button', { name: 'Account menu', exact: true })
      );
      if (state === 'live-space') {
        await expectUnclipped(
          page.getByRole('button', { name: 'Return to Chess, your turn' })
        );
      }
    });
  }
}

async function expectCurrentContrast(current: Locator) {
  const { clip, ink, edge, ring } = await current.evaluate((item) => {
    const label = item.querySelector('[data-slot="label"]');
    if (!label) throw new Error('Missing current navigation label');
    const box = item.getBoundingClientRect();
    const style = getComputedStyle(item);
    const width = Number.parseFloat(style.outlineWidth);
    const gap = Number.parseFloat(style.outlineOffset);
    if (width <= 0 || gap <= 0)
      throw new Error('Expected a separate keyboard focus outline');
    const edge = width + gap + 2;
    return {
      clip: {
        x: Math.floor(box.x + box.width / 2),
        y: Math.round(box.y) - edge,
        width: 1,
        height: edge + Math.floor(box.height / 2),
      },
      ink: getComputedStyle(label).color,
      edge,
      ring: edge - gap - Math.ceil(width / 2),
    };
  });
  const text = parseColor(ink);
  if (!text) throw new Error(`Invalid navigation label color ${ink}`);
  const strip = await current.page().screenshot({
    clip,
    scale: 'css',
    style: '[aria-current="page"] > * { visibility: hidden !important; }',
  });
  const paint = await current.evaluate(
    async (_, { png, edge, ring }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const context = document.createElement('canvas').getContext('2d');
      if (!context) throw new Error('Missing canvas context');
      context.drawImage(image, 0, 0);
      const pixels = new DataView(
        context.getImageData(0, 0, 1, image.height).data.buffer
      );
      const pixel = (y: number) => ({
        r: pixels.getUint8(y * 4),
        g: pixels.getUint8(y * 4 + 1),
        b: pixels.getUint8(y * 4 + 2),
      });
      return {
        bar: pixel(0),
        ring: pixel(ring),
        edge: pixel(edge),
        fill: pixel(image.height - 1),
      };
    },
    { png: strip.toString('base64'), edge, ring }
  );
  expect(contrastRatio(text, paint.fill)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(paint.edge, paint.bar)).toBeGreaterThanOrEqual(3);
  expect(contrastRatio(paint.ring, paint.bar)).toBeGreaterThanOrEqual(3);
}

for (const theme of ['dark', 'light'] as const) {
  test(`storybook integration: current wide navigation and keyboard focus contrast in ${theme} mode`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 844 });
    await page.goto(
      `/iframe.html?id=screens-shell-app-bar--search-current&viewMode=story&globals=theme:${theme}`
    );
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true'
    );
    const nav = page.getByRole('navigation', { name: 'Navigation' });
    const current = nav.getByRole('button', { name: 'Search' });
    await expect(current).toHaveAttribute('aria-current', 'page');
    await nav.getByRole('button', { name: 'Spaces' }).press('Tab');
    await expect(current).toBeFocused();
    await expect(current).toHaveCSS('outline-style', 'solid');
    await expectCurrentContrast(current);
    await page.emulateMedia({
      forcedColors: 'active',
      colorScheme: theme === 'dark' ? 'light' : 'dark',
    });
    await expectCurrentContrast(current);
  });
}

for (const width of [320, 1440]) {
  test(`storybook integration: the live spaces list shows complete host names at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.goto(
      '/iframe.html?id=screens-space-live-spaces--open&viewMode=story'
    );
    const rows = page.locator('[data-activity-switcher]');
    await expect(rows).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    const hosts = rows.getByText(/^Hosted by /);
    await expect(hosts).toHaveCount(4);
    await expect(hosts.last()).toHaveText(
      'Hosted by a_really_long_username_that_goes'
    );
    await hosts.last().scrollIntoViewIfNeeded();
    await expectUnclipped(hosts.last());
    expect(
      await hosts.evaluateAll((elements) =>
        elements.every(
          (element) =>
            element.scrollWidth <= element.clientWidth &&
            element.scrollHeight <= element.clientHeight &&
            element.clientHeight <=
              4 * Number.parseFloat(getComputedStyle(element).lineHeight)
        )
      )
    ).toBe(true);
    await expectUnclipped(rows.last().getByRole('button', { name: /^Leave / }));
  });

  test(`storybook integration: the opening lobby reserves the same space for the dinosaur at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const positions = [];
    for (const id of [
      'screens-shell-cold-spaces--opening',
      'screens-app-fresh-landing--served',
    ]) {
      await page.goto(`/iframe.html?id=${id}&viewMode=story`);
      await page
        .locator('#storybook-root[data-story-ready="true"]')
        .waitFor({ state: 'attached' });
      const art = page.locator('[data-brand-scene]');
      await expect(art).toHaveAttribute('aria-hidden', 'true');
      await page.evaluate(() => document.fonts.ready);
      await expectUnclipped(art);
      await expectUnclipped(
        page.getByRole('button', { name: 'New space', exact: true })
      );
      positions.push(await art.boundingBox());
    }
    expect(positions[0]).toEqual(positions[1]);
  });
}
