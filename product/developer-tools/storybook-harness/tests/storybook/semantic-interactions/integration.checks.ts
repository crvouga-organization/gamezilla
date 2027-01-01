import { getBreakpoint } from '@platform/ui-shared/breakpoints';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { expectUsableGeometry } from '../geometry-check';
import { settleMotion } from '../settle-motion';

async function expectSettledGeometry(page: Page) {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click({ trial: true });
  await settleMotion(page);
  await expectUsableGeometry(page);
}

async function openSurface(page: Page, story: string) {
  await page.goto(
    '/iframe.html?id=' + story + '&viewMode=story&globals=motion:system'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expectSettledGeometry(page);
}

async function verifyFocusCycle(page: Page, surface: Locator) {
  for (const key of ['Tab', 'Shift+Tab']) {
    const targets = await surface
      .locator('button:enabled, input:enabled, a[href]')
      .count();
    expect(targets).toBeGreaterThan(1);
    for (let step = 0; step <= targets; step++) {
      await page.keyboard.press(key);
      await expect
        .poll(() =>
          surface.evaluate((node) => node.contains(document.activeElement))
        )
        .toBe(true);
    }
  }
}

test('storybook integration: controls follow live changes to the system motion preference', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(
    '/iframe.html?id=screens-account--signed-in&viewMode=story&globals=motion:system'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const connect = page
    .getByTestId('account-sign-in-method-passkey')
    .getByRole('button', { name: 'Connect', exact: true });
  const theme = page.locator('[data-component="ThemeProvider"]').first();
  await expect(connect).toBeVisible();
  const fast = await connect.evaluate((button) => {
    const value =
      getComputedStyle(button).getPropertyValue('--ui-duration-fast');
    return CSSNumericValue.parse(value).to('s').value;
  });
  expect(fast).toBeGreaterThan(0);
  const durations = () =>
    connect.evaluate((button) => [
      ...new Set(getComputedStyle(button).transitionDuration.split(', ')),
    ]);
  await expect.poll(durations).toEqual([`${fast}s`]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(theme).toHaveAttribute('data-reduced-motion', 'true');
  await expect.poll(durations).toEqual(['0s']);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(theme).not.toHaveAttribute('data-reduced-motion', 'true');
  await expect.poll(durations).toEqual([`${fast}s`]);
});

const profileSizes = [
  [390, 844],
  [320, 568],
  [320, 740],
  [599, 360],
  [844, 390],
  [768, 844],
  [1280, 844],
  [1440, 844],
  [1440, 900],
] as const;

function verticalBounds(locator: Locator) {
  return locator.evaluate((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    return { top, bottom };
  });
}

async function expectClearActions(
  page: Page,
  message: Locator,
  label: 'Save details' | 'Retry save',
  position: 'above' | 'below' = 'above'
) {
  const save = page.getByRole('button', { name: label, exact: true });
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  await settleMotion(page);
  await expect(message).toBeInViewport({ ratio: 0.99 });
  const notice = await verticalBounds(message);
  for (const action of [save, cancel]) {
    await expect(action).toBeInViewport({ ratio: 0.99 });
    const button = await verticalBounds(action);
    const gap =
      position === 'above'
        ? button.top - notice.bottom
        : notice.top - button.bottom;
    expect(gap).toBeGreaterThanOrEqual(8);
    await action.click({ trial: true });
  }
}

for (const outcome of ['location-denied', 'location-captured']) {
  for (const [width, height] of profileSizes) {
    test(`storybook integration: profile ${outcome} reveals the result at ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(
        '/iframe.html?id=screens-profile-details--' +
          outcome +
          '&viewMode=story'
      );
      const form = page.locator('form');
      const message = form.getByTestId('profile-location-feedback');
      await expect(message).toBeVisible();
      await expect(
        page
          .getByRole('region', { name: 'Alerts' })
          .filter({ hasText: /location/i })
      ).toHaveCount(0);
      const failed = outcome === 'location-denied';
      if (failed) {
        await expect(message).toContainText(
          'Your device location is still saved.'
        );
        await expect(form.getByRole('alert')).toBeInViewport({ ratio: 0.99 });
        if (width === 1440)
          await expect(
            form.getByRole('heading', { name: 'Where you are' })
          ).toBeInViewport({ ratio: 0.99 });
      }
      await expectClearActions(
        page,
        message,
        failed ? 'Retry save' : 'Save details'
      );
      await page.getByTestId('profile-play-style-help').click({ trial: true });
    });
  }
}

test('storybook integration: profile saved keeps both form actions clear through resizing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-profile-details--saved&viewMode=story'
  );
  const message = page
    .getByRole('region', { name: 'Alerts' })
    .filter({ hasText: 'Profile details saved' });
  await expect(message).toBeVisible();
  for (const [width, height] of [...profileSizes, [390, 844] as const]) {
    await page.setViewportSize({ width, height });
    await expectClearActions(
      page,
      message,
      'Save details',
      getBreakpoint(width) === 'desktop' ? 'below' : 'above'
    );
  }
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(
    'storybook integration: email task retains draft and focus across layout changes with ' +
      reducedMotion,
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await openSurface(page, 'screens-account-email-sign-in--address');
      const dialog = page.getByRole('dialog');
      const address = dialog.getByRole('textbox', { name: 'Email address' });
      const draft = 'a'.repeat(55) + '@example.org';
      await address.fill(draft);
      for (const width of [1280, 320, 844, 390]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(address).toHaveValue(draft);
        await expect(address).toBeFocused();
        await expectSettledGeometry(page);
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);
      }
      await verifyFocusCycle(page, dialog);
    }
  );
}

test('storybook integration: a pending creation stays locked and recovers after resizing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto(
    '/iframe.html?id=screens-spaces-home--creating-space&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const create = page.getByTestId('space-start');
  await create.click();
  await page
    .locator('#storybook-root')
    .evaluate((node) =>
      node.dispatchEvent(new CustomEvent('advance-story-time', { detail: 500 }))
    );
  await expect(create).toHaveAttribute('aria-busy', 'true');
  for (const width of [1280, 320, 844, 390]) {
    await page.setViewportSize({ width, height: 820 });
    await expect(page.locator('[data-screen="spaces"]')).toHaveAttribute(
      'data-mode',
      getBreakpoint(width) === 'desktop' ? 'wide' : 'compact'
    );
    await settleMotion(page);
    await expect(create).toHaveCount(1);
    await expect(create).toHaveAttribute('aria-busy', 'true');
    await expect(create).toBeDisabled();
    await expectUsableGeometry(page);
  }
  await page.getByTestId('space-card-robin_42').click();
  await expect(create).toBeEnabled();
  await expect(create).not.toHaveAttribute('aria-busy', 'true');
});

test('storybook integration: native range keeps its accessible value and limits on resize', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=components-data-display-rangecontrol--states&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const position = page.getByRole('slider', { name: 'Position' });
  await expect(position).toHaveValue('20');
  for (const [key, value] of [
    ['End', '100'],
    ['ArrowRight', '100'],
    ['Home', '0'],
    ['ArrowLeft', '0'],
    ['ArrowUp', '1'],
  ] as const) {
    await position.press(key);
    await expect(position).toHaveValue(value);
    await expect(position).toHaveAttribute(
      'aria-valuetext',
      value + ' percent'
    );
  }
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(position).toBeFocused();
    await expect(position).toHaveValue('1');
    await expectUsableGeometry(page);
  }
});

test('storybook integration: the player list is reachable, scrollable and escapable by keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 780 });
  await page.goto(
    '/iframe.html?id=screens-game-sessions-stage-board-priority--four-players&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  const players = page.getByRole('region', { name: 'Players', exact: true });
  await expect(players).toBeVisible();
  await expect(players).not.toHaveAttribute('tabindex', '0');
  await expect
    .poll(() =>
      players.evaluate((node) => node.scrollHeight <= node.clientHeight)
    )
    .toBe(true);
  await page.setViewportSize({ width: 1440, height: 420 });
  await expect(players).not.toHaveAttribute('tabindex', '0');
  const shortWindow = { width: 1440, height: 280 };
  await page.setViewportSize(shortWindow);
  await expectKeyboardScrolling(page, players);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(players).not.toHaveAttribute('tabindex', '0');
  await page.setViewportSize(shortWindow);
  await expect(players).toHaveAttribute('tabindex', '0');
  await expectUsableGeometry(page);
});

async function expectKeyboardScrolling(page: Page, region: Locator) {
  await expect(region).toHaveAttribute('tabindex', '0');
  await region.focus();
  await expect(region).toBeFocused();
  await page.keyboard.press('End');
  await expect
    .poll(() => region.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(0);
  await page.keyboard.press('Home');
  await expect.poll(() => region.evaluate((node) => node.scrollTop)).toBe(0);
  await page.keyboard.press('Tab');
  await expect(region).not.toBeFocused();
}

test('storybook integration: followers can inspect recorded moves by keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-history-replay--following-device&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole('main')).toHaveCount(1);
  const moves = page.getByTestId('game-history-review-moves');
  const original = await moves.elementHandle();
  await expect(moves).toHaveRole('region');
  await expect(moves).toHaveAccessibleName(/.+/);
  await expect(moves).toHaveAttribute('tabindex', '0');
  await expect(moves.getByRole('button').first()).toBeDisabled();
  await expect(
    moves.locator('xpath=ancestor::fieldset[@disabled]')
  ).toHaveCount(0);
  const position = page.getByTestId('game-history-review-move');
  const before = await position.getAttribute('data-ply');
  expect(before).not.toBeNull();
  await moves.focus();
  await expect(moves).toBeFocused();
  const distance = () => moves.evaluate((node) => Math.abs(node.scrollLeft));
  await page.keyboard.press('ArrowLeft');
  await expect.poll(distance).toBeGreaterThan(0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(distance).toBe(0);
  await page.keyboard.press('Tab');
  await expect(moves).not.toBeFocused();
  await page.keyboard.press('Home');
  await expect(position).toHaveAttribute('data-ply', before ?? '');
  await page.setViewportSize({ width: 1440, height: 844 });
  await expect(moves).not.toHaveAttribute('tabindex', '0');
  expect(await original?.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.getByRole('main')).toHaveCount(1);
  await expectUsableGeometry(page);
});

test('storybook integration: notebook suggestions keep focus and the keyboard can leave in both directions', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=screens-inspector-client-sql--empty-database&viewMode=story'
  );
  const editor = page.getByRole('textbox', { name: 'SQL cell 1', exact: true });
  await expect(editor).toHaveAccessibleDescription(/Escape then Tab/);
  await editor.fill('sel');
  const options = page.getByRole('listbox', { name: 'SQL completions' });
  const selected = options.getByRole('option', { selected: true }).first();
  await expect(selected).toContainText(/select/i);
  await expect(editor).toHaveAttribute(
    'aria-controls',
    (await options.getAttribute('id')) ?? 'missing'
  );
  await expect(editor).toHaveAttribute(
    'aria-activedescendant',
    (await selected.getAttribute('id')) ?? 'missing'
  );
  await editor.press('Tab');
  await expect(editor).toHaveValue(/^select$/i);
  await expect(editor).toBeFocused();
  await expect(options).toBeHidden();
  await editor.fill('sel');
  await selected.click();
  await expect(editor).toHaveValue(/^select$/i);
  await expect(editor).toBeFocused();
  await editor.fill('sel');
  await expect(options).toBeVisible();
  await editor.press('Escape');
  await expect(options).toBeHidden();
  await editor.press('Tab');
  await expect(editor).not.toBeFocused();
  await expect(editor).toHaveValue('sel');
  await editor.focus();
  await editor.press('Shift+Tab');
  await expect(editor).not.toBeFocused();
  await expect(editor).toHaveValue('sel');
});

for (const [width, height, theme] of [
  [320, 640, 'light'],
  [844, 390, 'dark'],
  [1440, 900, 'light'],
] as const) {
  test(`storybook integration: settings destinations and preference controls at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(
      `/iframe.html?id=screens-settings-index--default&viewMode=story&globals=theme:${theme}`
    );
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true'
    );
    await page.evaluate(() => document.fonts.ready);
    const account = page.getByRole('link', { name: /^Account\b/ });
    await expect(account).toHaveAttribute('href', '/more/account');
    await account.focus();
    await expect(account).toBeFocused();
    await settleMotion(page);
    await expectUsableGeometry(page);
    const toggle = page.getByRole('switch', { name: 'Work offline' });
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click({ trial: true });
    await toggle.focus();
    await expect(toggle).toBeFocused();
    await settleMotion(page);
    await expectUsableGeometry(page);
  });
}
