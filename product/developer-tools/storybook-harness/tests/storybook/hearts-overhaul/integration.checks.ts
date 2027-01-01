import { expect, test } from '../../../storybook/browser-test';
import { auditHearts, captureHearts, openHearts } from './evidence';
import { saveHeartsMetrics, startHeartsMetrics } from './metrics';

test.use({
  video: { mode: 'retain-on-failure', size: { width: 1440, height: 1024 } },
  trace: 'retain-on-failure',
});

const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
for (const viewport of viewports) {
  test.describe(`Hearts ${viewport.width} dark`, () => {
    test.use({
      viewport,
    });
    test('storybook integration: Hearts select revise and pass', async ({
      page,
    }, info) => {
      const failures: string[] = [];
      page.on('pageerror', (error) => failures.push(error.message));
      const cpuRate = viewport.width < 768 ? 4 : 1;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
      await openHearts(page, 'screens-games-hearts-board--passing');
      await captureHearts(page, info, 'before-selection');
      await startHeartsMetrics(page);
      const cards = page
        .getByRole('toolbar', { name: 'Your hand' })
        .getByRole('button');
      await expect(cards).toHaveCount(13);
      await cards.first().focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Space');
      await expect(page.locator('[aria-pressed="true"]')).toHaveCount(3);
      await captureHearts(page, info, 'three-selected');
      await page.keyboard.press('Space');
      await page.keyboard.press('End');
      await page.keyboard.press('Space');
      await expect(page.locator('[aria-pressed="true"]')).toHaveCount(3);
      await page.keyboard.press('Tab');
      const pass = page.getByTestId('game-session-board-pass');
      await expect(pass).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(pass).toHaveAttribute('aria-busy', 'true');
      await captureHearts(page, info, 'pass-sending');
      await saveHeartsMetrics(page, info, cpuRate);
      await auditHearts(page, info);
      expect(failures).toEqual([]);
    });
  });
}

test.describe(`Hearts states dark`, () => {
  for (const story of [
    'your-turn-to-play',
    'waiting-for-turn',
    'watching',
    'game-over',
    'cards-on-their-way',
    'pass-through-first-trick',
  ]) {
    test(`storybook integration: Hearts ${story}`, async ({ page }, info) => {
      await openHearts(page, `screens-games-hearts-board--${story}`);
      await captureHearts(page, info, story);
      await auditHearts(page, info);
    });
  }
});

test('storybook integration: Hearts resignation preserves the final hand without soliciting another pass', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHearts(page, 'screens-games-hearts-variants--lost-to-bots');
  const center = page.getByTestId('game-session-board-center');
  await expect(center).toHaveText('Game ended before the pass.');
  await expect(center).toBeInViewport({ ratio: 1 });
  const hand = page.getByRole('toolbar', { name: 'Your final hand' });
  await expect(hand.getByRole('button')).toHaveCount(13);
  await expect(hand.locator('button[aria-disabled="true"]')).toHaveCount(13);
  await expect(page.getByText(/Passing to|Choosing cards/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Show result' }).click();
  await page.getByTestId('game-result-close').click();
  await expect(center).toHaveText('Game ended before the pass.');
  await expect(hand.getByRole('button')).toHaveCount(13);
  for (const [width, height] of [
    [320, 454],
    [568, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(center).toBeInViewport({ ratio: 1 });
    await expect(hand).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await openHearts(page, 'screens-games-hearts-board--game-over');
  await page.getByTestId('game-result-close').click();
  await expect(center).toHaveText(
    'The game is over. Final scores: avery 42, jordan_plays 104, morgan 38, robin_42 76. morgan wins.'
  );
});
