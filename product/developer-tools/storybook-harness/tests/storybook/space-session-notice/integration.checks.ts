import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function openSpace(
  page: Page,
  story: string,
  width: number,
  height = width === 390 ? 844 : 900
) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.locator('[data-space-row="stage"]')).toHaveRole('region');
  await expect(page.locator('[data-space-row="stage"]')).toHaveAccessibleName(
    /.+/
  );
}

test('storybook integration: the page heading stays below the notice of an offline host on a phone', async ({
  page,
}) => {
  await openSpace(
    page,
    'screens-space-device-control--guest-host-offline',
    390
  );
  const notice = page.locator('[data-component="SpaceSessionNotice"]');
  const heading = page
    .locator('[data-space-row="stage"]')
    .getByRole('heading')
    .first();
  await expect(notice).toBeVisible();
  await expect(heading).toBeVisible();
  const noticeBox = await notice.boundingBox();
  const headingBox = await heading.boundingBox();
  expect(noticeBox).not.toBeNull();
  expect(headingBox).not.toBeNull();
  expect(noticeBox?.y ?? 0).toBeLessThan(headingBox?.y ?? 0);
  expect((noticeBox?.y ?? 0) + (noticeBox?.height ?? 0)).toBeLessThanOrEqual(
    headingBox?.y ?? 0
  );
});

const MIRROR_STATES = [
  'guest-spectating',
  'guest-mirror-offline',
  'guest-mirror-host-offline',
  'guest-mirror-syncing',
  'controller-disconnected',
  'switch-failed',
  'switching',
];

for (const [width, height] of [
  [375, 667],
  [390, 844],
  [667, 375],
  [1440, 900],
] as const)
  test(`storybook integration: a mirror at ${width}x${height} keeps one banner and one page place in every state`, async ({
    page,
  }) => {
    const places: Record<string, unknown> = {};
    for (const state of MIRROR_STATES) {
      await openSpace(
        page,
        `screens-space-device-control--${state}`,
        width,
        height
      );
      const banner = page.getByTestId('space-device-control-status');
      await expect(banner).toContainText('Spectating');
      await expect(page.getByTestId('space-use-this-device')).toBeInViewport({
        ratio: 1,
      });
      await expect(
        page.locator('[data-component="ToastStackReserve"]')
      ).toHaveCount(0);
      const [bannerBox, buttonBox, stageBox] = await Promise.all([
        banner.boundingBox(),
        page.getByTestId('space-use-this-device').boundingBox(),
        page.locator('[data-space-row="stage"]').boundingBox(),
      ]);
      places[state] = {
        banner: [bannerBox?.y, bannerBox?.height],
        button: [buttonBox?.y, buttonBox?.width],
        stage: stageBox?.y,
      };
    }
    expect(places).toEqual(
      Object.fromEntries(
        MIRROR_STATES.map((state) => [state, places['guest-spectating']])
      )
    );
  });

test('storybook integration: a returning host leaves the page in place on a phone', async ({
  page,
}) => {
  await openSpace(page, 'screens-space-device-control--host-returns', 390);
  const main = page.locator('[data-space-row="stage"]');
  const notice = page.locator('[data-component="SpaceSessionNotice"]');
  await expect(notice).toContainText('Reconnected to the space.');
  const room = await page
    .locator('[data-component="ToastStackReserve"]')
    .boundingBox();
  const headingBox = await main.getByRole('heading').first().boundingBox();
  const noticeBox = await notice.boundingBox();
  expect(room?.height ?? 0).toBeGreaterThan(0);
  expect((room?.y ?? 0) + (room?.height ?? 0)).toBeLessThanOrEqual(
    headingBox?.y ?? 0
  );
  expect((headingBox?.y ?? 0) + (headingBox?.height ?? 0)).toBeLessThanOrEqual(
    noticeBox?.y ?? 0
  );
});

test('storybook integration: a wide space keeps its session notice off the page flow', async ({
  page,
}) => {
  await openSpace(
    page,
    'screens-space-device-control--guest-host-offline',
    1440
  );
  await expect(
    page.locator('[data-component="SpaceSessionNotice"]')
  ).toBeVisible();
  await expect(page.locator('[data-component="ToastStackReserve"]')).toHaveCSS(
    'display',
    'none'
  );
});

for (const [role, story] of [
  ['guest', 'screens-space-device-control--host-returns'],
  ['host', 'screens-space-home--many-people'],
] as const) {
  test(`storybook integration: ${role} picker keeps People in the bar without a roster`, async ({
    page,
  }) => {
    await openSpace(page, story, 280);
    const launcher = page.locator('[data-component="SpaceLauncher"]');
    await expect(launcher).toBeVisible();
    await expect(launcher.locator('[data-member]')).toHaveCount(0);
    const people = page
      .locator('header[data-component="SpaceBar"]')
      .getByRole('button', {
        name: /^People(?:, \d+)? in this space/,
      });
    await expect(people).toBeVisible();
    await people.focus();
    await expect(people).toBeFocused();
  });
}

for (const story of [
  'screens-history-replay--following-device',
  'screens-game-sessions-turns--following-device',
  'screens-games-chess-board--spectator-view',
]) {
  test(`storybook integration: ${story} keeps the board and controls in view after rotation`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true'
    );
    const board = page.locator('[data-game-board]').first();
    const focus = page.getByRole('button', { name: 'Focus board' });
    for (const [width, height] of [
      [480, 320],
      [533, 320],
      [540, 320],
      [549, 360],
      [550, 360],
      [568, 320],
      [599, 360],
      [667, 375],
      [915, 412],
      [390, 480],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('space-use-this-device')).toBeInViewport({
        ratio: 1,
      });
      await expect(focus).toBeInViewport({ ratio: 1 });
      await expect(board).toBeInViewport({ ratio: 0.98 });
      if (story.includes('chess')) {
        await expect(
          page.locator('[data-component="ChessBoard"]')
        ).toBeInViewport({ ratio: 0.998 });
        await page
          .getByRole('button', { name: 'Flip board' })
          .click({ trial: true });
      }
      await focus.click();
      const restore = page.getByRole('button', { name: 'Show details' });
      await expect(restore).toHaveAttribute('aria-pressed', 'true');
      await expect(board).toBeInViewport({ ratio: 0.98 });
      expect((await board.boundingBox())?.height ?? 0).toBeGreaterThan(
        height < 360 ? 160 : 200
      );
      await expect(page.locator('[data-game-information]')).toBeHidden();
      const focused = await board.boundingBox();
      expect(
        Math.abs((focused?.x ?? 0) * 2 + (focused?.width ?? 0) - width)
      ).toBeLessThan(2);
      await restore.click();
      await expect(focus).toHaveAttribute('aria-pressed', 'false');
    }
  });
}
