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
