import type { Page } from '@playwright/test';
import { expect, test } from '../../../../storybook/browser-test';
import { auditHearts, captureHearts, openHearts } from '../evidence';
import { saveHeartsMetrics, startHeartsMetrics } from '../metrics';

test.use({
  video: { mode: 'retain-on-failure', size: { width: 1440, height: 1024 } },
  trace: 'retain-on-failure',
});

function handCards(page: Page) {
  return page.getByRole('toolbar', { name: 'Your hand' }).getByRole('button');
}

async function passWithTouch(page: Page) {
  const cards = handCards(page);
  for (const index of [0, 1, 2]) await cards.nth(index).tap();
  await page.getByTestId('game-session-board-pass').tap();
}

async function passWithKeyboard(page: Page) {
  const cards = handCards(page);
  for (let index = 0; index < 20; index++) {
    await page.keyboard.press('Tab');
    if (await cards.first().evaluate((card) => card === document.activeElement))
      break;
  }
  await expect(cards.first()).toBeFocused();
  for (const key of [
    'Space',
    'ArrowRight',
    'Space',
    'ArrowRight',
    'Space',
    'Tab',
  ])
    await page.keyboard.press(key);
  await expect(page.getByTestId('game-session-board-pass')).toBeFocused();
  await page.keyboard.press('Enter');
}

async function expectRefusedPass(page: Page) {
  const error = page.getByTestId('game-session-error');
  await expect(error).toContainText(
    'The choice could not be confirmed. Try again.'
  );
  await expect(page.locator('[data-game-board]').first()).toContainText(
    'The choice could not be confirmed. Try again.'
  );
  await expect(page.locator('[data-component="ToastStack"]')).toHaveCount(0);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(3);
  await expect(page.getByTestId('game-session-board-pass')).toBeEnabled();
}

async function retryWithTouch(page: Page) {
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(3);
  await page.getByTestId('game-session-board-pass').tap();
}

async function retryWithKeyboard(page: Page) {
  await expect(page.getByTestId('game-session-board-pass')).toBeFocused();
  await page.keyboard.press('Enter');
}

async function expectRetryAcknowledged(page: Page) {
  await expect(page.getByTestId('game-session-error')).toHaveCount(0);
  await expect(page.getByTestId('game-session-board-pass')).toHaveCount(0);
  await expect(
    page.locator('[aria-pressed="true"][aria-disabled="true"]')
  ).toHaveCount(3);
  await expect(
    page.getByText('Your cards are chosen. Waiting for every player to pass.', {
      exact: true,
    })
  ).toBeVisible();
}

test('storybook integration: Hearts stops passing advice while the other seats decide', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const line = page.getByTestId('companion-line');
  const hint = page.getByTestId('play-bots-hint');
  await openHearts(
    page,
    'screens-games-hearts-variants--companion-while-passing'
  );
  await expect(line).toContainText('Can you pass away a whole suit?');
  await expect(hint).toBeEnabled();
  await openHearts(
    page,
    'screens-games-hearts-variants--companion-after-passing'
  );
  await expect(line).toContainText('Your choice is in. Waiting for others.');
  await expect(line).not.toContainText('Can you pass away a whole suit?');
  await expect(line).toBeInViewport({ ratio: 1 });
  await expect(hint).toBeDisabled();
  await openHearts(
    page,
    'screens-games-hearts-variants--companion-while-playing'
  );
  await expect(line).toContainText('You play last');
  await expect(hint).toBeEnabled();
});

for (const width of [390, 1440]) {
  test.describe(`Hearts retry ${width} dark`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: width === 390 });
    test('storybook integration: Hearts refused pass preserves choices and retries', async ({
      page,
    }, info) => {
      const phone = width === 390;
      const rate = phone ? 4 : 1;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      await openHearts(page, 'screens-games-hearts-interaction--retry-pass');
      await startHeartsMetrics(page);
      if (phone) await passWithTouch(page);
      else await passWithKeyboard(page);
      await expectRefusedPass(page);
      await captureHearts(page, info, 'failed-pass-preserves-selection');
      if (phone) await retryWithTouch(page);
      else await retryWithKeyboard(page);
      await expectRetryAcknowledged(page);
      await captureHearts(page, info, 'retry-acknowledged');
      await saveHeartsMetrics(page, info, rate);
      await auditHearts(page, info);
    });
  });
}
