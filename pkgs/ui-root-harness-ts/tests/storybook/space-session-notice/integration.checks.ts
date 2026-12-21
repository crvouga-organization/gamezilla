import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const STORIES = [
  'screens-space-device-control--guest-host-offline',
  'screens-space-device-control--guest-mirror-host-offline',
];

async function openSpace(page: Page, story: string, width: number) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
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

for (const story of STORIES)
  test(`storybook integration: ${story} keeps the page heading below the session notice on a phone`, async ({
    page,
  }) => {
    await openSpace(page, story, 390);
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
  test(`storybook integration: overflowing ${role} roster can scroll with the keyboard`, async ({
    page,
  }) => {
    await openSpace(page, story, 280);
    const roster = page.locator(
      `[data-component="SpaceLauncher"] [data-guest="${role === 'guest'}"]`
    );
    const people = roster.locator('section');
    await expect(people).toBeVisible();
    await expect(roster).toHaveAttribute('tabindex', '0');
    await roster.focus();
    await page.keyboard.press('ArrowDown');
    await expect
      .poll(() => roster.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);
  });
}
