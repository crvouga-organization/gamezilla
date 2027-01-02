// @io-wall-ok timers
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

// regression: space-management-stories-document-examples
test('storybook integration: space management stories document the production components', async ({
  request,
}) => {
  const response = await request.get('/manifests/components.json');
  await expect(response).toBeOK();
  const manifest: unknown = await response.json();
  for (const [id, name, file] of [
    [
      'screens-spaces-members',
      'SpaceMemberRosterView',
      'space-member-roster-view',
    ],
    ['screens-spaces-share', 'SpaceSharingPanel', 'space-sharing-panel'],
    [
      'screens-spaces-remove-person',
      'SpaceManagementView',
      'space-management-view',
    ],
  ] as const) {
    expect(manifest).toMatchObject({
      components: {
        [id]: {
          reactComponentMeta: {
            exportName: name,
            filePath: expect.stringContaining(
              `/product/spaces/spaces-client/src/${file}.tsx`
            ),
          },
        },
      },
    });
  }
});

async function open(
  page: Page,
  id: string,
  width: number,
  viewpoint: 'host' | 'guest' = 'host'
): Promise<void> {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(
    `/iframe.html?id=${id}&viewMode=story&globals=theme:light${viewpoint === 'guest' ? ';spaceViewpoint:guest' : ''}`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
}

function delayFramesWhileStarting(): void {
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) =>
    document.querySelector('[data-starting-style]') === null
      ? frame(callback)
      : frame(() => {
          window.setTimeout(() => frame(callback), 300);
        });
}

// regression: crash-details-asserted-before-fade-in
test('storybook integration: the crash screen details are shown once their fade-in starts on a slow frame', async ({
  page,
}) => {
  await page.addInitScript(delayFramesWhileStarting);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-shell-crash--long-message-details&viewMode=story&globals=theme:dark'
  );
  await expect
    .poll(() =>
      page
        .locator('#storybook-root')
        .evaluate((root) =>
          root.getAttribute('data-story-status') === 'error'
            ? `error: ${root.getAttribute('data-story-error')}`
            : root.getAttribute('data-story-ready')
        )
    )
    .toBe('true');
  await expect(
    page.getByRole('region', { name: 'Error message' })
  ).toBeVisible();
});

// regression: storybook-screen-missing-product-navigation
test('storybook integration: the compact lobby keeps the production bottom tabs', async ({
  page,
}) => {
  await open(page, 'screens-spaces-home--populated', 390);
  await expect(
    page.getByRole('navigation', { name: 'Navigation' })
  ).toBeVisible();
  await expect(page.getByTestId('tab-spaces')).toBeVisible();
  await expect(page.getByTestId('tab-profile')).toBeVisible();
  await expect(page.locator('[data-component="AppBar"]')).toHaveCount(0);
});

// regression: storybook-sidebar-story-misses-initial-mount
test('storybook integration: screens-shell-app-bar--spaces-current renders the signed-in account in the desktop app bar', async ({
  page,
}) => {
  await open(page, 'screens-shell-app-bar--spaces-current', 1440);
  const bar = page.locator('[data-component="AppBar"]');
  await expect(
    bar.getByRole('button', { name: 'Account menu', exact: true })
  ).toBeVisible();
});

test('storybook integration: screens-spaces-home--populated keeps the production desktop app bar', async ({
  page,
}) => {
  await open(page, 'screens-spaces-home--populated', 1440);
  const bar = page.locator('[data-component="AppBar"]');
  await expect(bar).toBeVisible();
  await expect(bar.getByTestId('tab-spaces')).toBeVisible();
  await expect(
    bar.getByRole('button', { name: 'Account menu', exact: true })
  ).toBeVisible();
  await expect(page.locator('[data-component="AppTabBar"]')).toHaveCount(0);
});

test('storybook integration: an open space on desktop shows its own bar in place of the app bar', async ({
  page,
}) => {
  await open(page, 'screens-space-home--host-choosing', 1440);
  await expect(page.locator('[data-component="SpaceBar"]')).toHaveCount(1);
  await expect(page.locator('[data-component="AppBar"]')).toHaveCount(0);
  await expect(page.locator('[data-component="AppTabBar"]')).toHaveCount(0);
});

// regression: storybook-space-home-two-space-headers
test('storybook integration: screens-space-home--host-choosing has exactly one real compact space header', async ({
  page,
}) => {
  await open(page, 'screens-space-home--host-choosing', 390);
  await expect(page.getByTestId('space-title')).toHaveCount(1);
  await expect(page.getByTestId('space-title')).toHaveText('Friday game night');
  const bar = page.locator('[data-space-row="actions"]');
  await expect(bar).toHaveCount(1);
  await expect(
    bar.getByRole('button', { name: 'Account menu', exact: true })
  ).toHaveCount(0);
  await expect(bar.getByTestId('space-name')).toHaveText('Friday game night');
  await expect(page.locator('[data-component="AppTabBar"]')).toHaveCount(0);
});

test('storybook integration: a stack route keeps its header without bottom tabs', async ({
  page,
}) => {
  await open(page, 'screens-settings-index--default', 390);
  await expect(
    page.getByRole('switch', { name: 'Sound', exact: true })
  ).toBeVisible();
  await expect(page.locator('[data-component="AppTabBar"]')).toHaveCount(0);
});

// regression: space-menu-tooltip-obscures-choosing-heading
// regression: space-bar-minimize-tooltip-over-stage
test('storybook integration: a focused Minimize button keeps the choosing heading clear on a phone', async ({
  page,
}) => {
  await open(page, 'space-choosing--screen', 390, 'guest');
  await page.keyboard.press('Tab');
  const minimize = page.getByRole('button', { name: 'Minimize space' });
  await minimize.focus();
  await expect(minimize).toBeFocused();
  const tip = page.getByRole('tooltip').filter({ hasText: 'Minimize space' });
  await expect(tip).toBeVisible();
  const bubble = await tip.boundingBox();
  const heading = await page
    .getByRole('heading', { name: /is choosing a mode/i })
    .boundingBox();
  if (!bubble || !heading) throw new Error('Missing tooltip or heading');
  expect(bubble.y + bubble.height).toBeLessThanOrEqual(heading.y);
});

type ActionName = string | RegExp;

function spaceActions(end: string): readonly ActionName[] {
  return [
    'Space settings',
    /^People(?:, \d+)? in this space/,
    'Minimize space',
    end,
  ];
}

async function expectTarget(
  width: number,
  button: ReturnType<Page['locator']>,
  backMiddle: number
): Promise<{ x: number; width: number }> {
  await expect(button).toBeInViewport({ ratio: 1 });
  const box = await button.boundingBox();
  if (!box) throw new Error('Missing space bar button');
  const target = width >= 1024 ? 36 : 44;
  expect(box.width).toBeGreaterThanOrEqual(target);
  expect(box.height).toBeGreaterThanOrEqual(target);
  expect(Math.abs(box.y + box.height / 2 - backMiddle)).toBeLessThan(2);
  return box;
}

async function expectSpaceActions(
  page: Page,
  width: number,
  story: string,
  end: string
): Promise<void> {
  await open(page, `screens-space-home--${story}`, width);
  const names = spaceActions(end);
  const bar = page.locator('[data-space-row="actions"]');
  const buttons = bar.locator('[data-space-row="tools"] button');
  await expect(buttons).toHaveCount(names.length);
  const back = await bar.getByRole('button').first().boundingBox();
  if (!back) throw new Error('Missing Back button');
  const backMiddle = back.y + back.height / 2;
  let previousRight = back.x + back.width;
  const icon = bar.getByRole('button').first().locator('svg').first();
  const iconSize = await icon.boundingBox();
  expect(iconSize).toBeTruthy();
  for (const [index, name] of names.entries()) {
    const button = buttons.nth(index);
    await expect(button).toHaveAccessibleName(name);
    const box = await expectTarget(width, button, backMiddle);
    const glyph = await button.locator('svg').first().boundingBox();
    expect(glyph?.width).toBe(iconSize?.width);
    expect(glyph?.height).toBe(iconSize?.height);
    expect(box.x).toBeGreaterThanOrEqual(previousRight);
    previousRight = box.x + box.width;
  }
  await expect(
    bar.locator('[data-space-row="tools"] [data-space-row="divider"]')
  ).toHaveCount(1);
  await expect(bar.getByTestId('space-title')).toHaveCount(1);
}

// regression: space-toolbar-wraps-on-phone
test('storybook integration: every host space action fits at 320px with a long title', async ({
  page,
}) => {
  await expectSpaceActions(page, 320, 'long-name', 'Stop space');
});

for (const width of [390, 1440]) {
  test(`storybook integration: every host space action fits at ${width}px with a long title`, async ({
    page,
  }) => {
    await expectSpaceActions(page, width, 'long-name', 'Stop space');
  });
}

for (const width of [320, 390, 1440]) {
  test(`storybook integration: every guest space action fits at ${width}px`, async ({
    page,
  }) => {
    await expectSpaceActions(page, width, 'guest-waiting', 'Leave space');
  });
}

type ShellBox = { x: number; y: number; width: number; height: number };

type BarChromeStyle = {
  backgroundColor: string;
  borderRadius: string;
  boxShadow: string;
};

async function expectInsideBar(
  page: Page,
  id: string,
  selector: string,
  barBox: ShellBox
): Promise<ShellBox> {
  const region = page.locator(selector).first();
  await expect(region, `${id}: ${selector}`).toBeVisible();
  const box = await region.boundingBox();
  if (!box) throw new Error(`${id}: missing ${selector}`);
  expect(box.x, `${id}: ${selector} left edge`).toBeGreaterThanOrEqual(
    barBox.x - 1
  );
  expect(
    box.x + box.width,
    `${id}: ${selector} right edge`
  ).toBeLessThanOrEqual(barBox.x + barBox.width + 1);
  return box;
}

async function readBarChrome(
  barFrame: ReturnType<Page['locator']>
): Promise<BarChromeStyle> {
  return barFrame.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
      boxShadow: style.boxShadow,
    };
  });
}

async function measureShellStoryLayout(
  page: Page,
  id: string
): Promise<{
  columnBox: ShellBox;
  barBox: ShellBox;
  barChrome: BarChromeStyle;
}> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story&globals=theme:dark`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const columnBox = await page
    .locator('[data-region="column"]')
    .first()
    .boundingBox();
  const barFrame = page
    .locator(
      '[data-bar-frame]:has(> :is([data-component="AppBar"], [data-component="SpaceBar"]))'
    )
    .first();
  const barBox = await barFrame.boundingBox();
  if (!columnBox || !barBox) {
    throw new Error(`${id}: missing column or bar`);
  }
  const barChrome = await readBarChrome(barFrame);
  const contentBox = await expectInsideBar(
    page,
    id,
    '[data-region="content"]',
    barBox
  );
  expect(contentBox.width, `${id}: content width`).toBeLessThanOrEqual(
    barBox.width + 1
  );
  if (id.includes('-games-')) {
    for (const selector of [
      '[data-game-column]',
      '[data-game-fixed]',
      '[data-game-slot="stage"]',
      '[data-game-slot="controls"]',
    ]) {
      await expectInsideBar(page, id, selector, barBox);
    }
    const overflowX = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(overflowX, `${id}: horizontal overflow`).toBeLessThanOrEqual(1);
  }
  return { columnBox, barBox, barChrome };
}

test('storybook integration: top bar and all content maintain exact invariant max width across app, space, and board screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const barWidths: number[] = [];
  const barHeights: number[] = [];
  const barXs: number[] = [];
  const barYs: number[] = [];
  const barChromes: BarChromeStyle[] = [];
  const columnWidths: number[] = [];
  const columnXs: number[] = [];
  for (const id of [
    'screens-profile-edit--menu',
    'screens-spaces-home--populated',
    'screens-space-home--host-choosing',
    'screens-games-numberlink-puzzle--in-progress',
    'screens-games-sokoban-puzzle--maximum-board',
  ]) {
    const { columnBox, barBox, barChrome } = await measureShellStoryLayout(
      page,
      id
    );
    columnWidths.push(columnBox.width);
    columnXs.push(columnBox.x);
    barWidths.push(barBox.width);
    barHeights.push(barBox.height);
    barXs.push(barBox.x);
    barYs.push(barBox.y);
    barChromes.push(barChrome);
  }
  expect(columnWidths[0]).toBeGreaterThanOrEqual(1198);
  expect(columnWidths[0]).toBeLessThanOrEqual(1202);
  expect(columnXs[0]).toBeGreaterThanOrEqual(358);
  expect(columnXs[0]).toBeLessThanOrEqual(362);
  expect(
    Math.max(...columnWidths) - Math.min(...columnWidths)
  ).toBeLessThanOrEqual(1);
  expect(Math.max(...columnXs) - Math.min(...columnXs)).toBeLessThanOrEqual(1);
  expect(barWidths[0]).toBeGreaterThanOrEqual(1166);
  expect(barWidths[0]).toBeLessThanOrEqual(1170);
  expect(barXs[0]).toBeGreaterThanOrEqual(374);
  expect(barXs[0]).toBeLessThanOrEqual(378);
  expect(Math.max(...barWidths) - Math.min(...barWidths)).toBeLessThanOrEqual(
    1
  );
  expect(Math.max(...barHeights) - Math.min(...barHeights)).toBeLessThanOrEqual(
    1
  );
  expect(Math.max(...barXs) - Math.min(...barXs)).toBeLessThanOrEqual(1);
  expect(Math.max(...barYs) - Math.min(...barYs)).toBeLessThanOrEqual(1);
  for (const chrome of barChromes) {
    expect(chrome).toEqual(barChromes[0]);
  }
});

async function expectNumberlinkHeaderToFit(
  page: Page,
  state: 'in-progress' | 'solved-board'
) {
  await page.goto(
    `/iframe.html?id=screens-games-numberlink-puzzle--${state}&viewMode=story&globals=theme:dark`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  if (state === 'solved-board') {
    const result = page.getByRole('dialog', { name: 'Puzzle solved' });
    await expect(result).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(result).toBeHidden();
  }
  const headOverflow = await page
    .locator('[data-game-column] > :first-child')
    .first()
    .evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(headOverflow).toBeLessThanOrEqual(1);
}

test('storybook integration: profile edit identity right-aligns with avatar and Numberlink SpeechBubble adapts to dark mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    '/iframe.html?id=screens-profile-edit--menu&viewMode=story&globals=theme:dark'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const identityBox = await page.getByText('@avery').first().boundingBox();
  const avatarBox = await page.getByLabel('Your avatar').first().boundingBox();
  expect(identityBox).not.toBeNull();
  expect(avatarBox).not.toBeNull();
  if (identityBox && avatarBox) {
    expect(
      Math.abs(
        identityBox.x + identityBox.width - (avatarBox.x + avatarBox.width)
      )
    ).toBeLessThanOrEqual(4);
  }

  await expectNumberlinkHeaderToFit(page, 'in-progress');
  await expectNumberlinkHeaderToFit(page, 'solved-board');
  const bubble = page.locator('[data-component="SpeechBubble"]');
  await expect(bubble).toBeVisible();
  await expect(bubble).not.toHaveAttribute('data-theme', /.*/);
  const bg = await bubble
    .locator('> div')
    .last()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  const match = bg.match(/\d+/g);
  expect(match).not.toBeNull();
  if (match) {
    for (const channel of match.slice(0, 3).map(Number)) {
      expect(channel).toBeLessThan(100);
    }
  }
});
