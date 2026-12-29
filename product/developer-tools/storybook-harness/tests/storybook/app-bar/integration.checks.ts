import type { Locator, Page } from '@playwright/test';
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

  test(`storybook integration: the opening lobby reserves the same space for the game table at ${width}px`, async ({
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
      const art = page.locator('[data-game-table]');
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

const BELLS = [
  {
    bar: 'wide app bar',
    width: 1440,
    stories: [
      'screens-shell-app-bar--spaces-current',
      'screens-shell-app-bar--unread-notifications',
      'screens-shell-app-bar--many-unread-notifications',
    ],
  },
  {
    bar: 'phone tab bar',
    width: 390,
    stories: [
      'screens-shell-tab-bar--notifications-current',
      'screens-shell-tab-bar--unread-notifications',
      'screens-shell-tab-bar--many-unread-notifications',
    ],
  },
  {
    bar: 'space bar',
    width: 390,
    stories: [
      'shell-space-bar-destinations--notifications',
      'shell-space-bar-destinations--unread-notifications',
    ],
  },
];

async function bellPlaces(page: Page, story: string) {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  return page.locator('[data-component="BadgedIcon"]').evaluate((bell) => {
    const place = (element: Element | null | undefined) => {
      const box = element?.getBoundingClientRect();
      return box
        ? [box.x, box.y, box.width, box.height].map(Math.round)
        : undefined;
    };
    const control = bell.closest('button, a');
    const label = control?.querySelector('[data-slot="label"]');
    const mark = bell.querySelector('[data-component="Badge"]');
    const beside =
      label !== undefined &&
      label !== null &&
      label.getBoundingClientRect().left > bell.getBoundingClientRect().right;
    const words = [...(mark?.querySelectorAll('*') ?? [])];
    return {
      whole: words.every((word) => word.scrollWidth <= word.clientWidth),
      still: {
        icon: place(bell.firstElementChild),
        label: place(label),
        controls: [...(control?.parentElement?.children ?? [])].map(place),
      },
      free:
        !beside ||
        mark === null ||
        mark.getBoundingClientRect().right <=
          label.getBoundingClientRect().left,
    };
  });
}

// regression: bell-moves-when-its-count-appears
test('storybook integration: the bell of every bar keeps its place with any count', async ({
  page,
}) => {
  for (const { bar, width, stories } of BELLS) {
    await page.setViewportSize({ width, height: 844 });
    const places = [];
    for (const story of stories) places.push(await bellPlaces(page, story));
    for (const { still, free, whole } of places) {
      expect([bar, still]).toEqual([bar, places[0]?.still]);
      expect([bar, free, whole]).toEqual([bar, true, true]);
    }
  }
});
