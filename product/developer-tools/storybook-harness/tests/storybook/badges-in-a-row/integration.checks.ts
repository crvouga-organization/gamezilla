import { expect, test } from '../../../storybook/browser-test';

const SCREENS = [
  'screens-account-devices--populated',
  'screens-history-insights--compare-one-player',
  'screens-matchmaking-live-match--fleet-ready',
  'screens-profile-tab--bot',
  'screens-spaces-members--populated',
  'product-game-frame-game-over--states',
] as const;

const SIZES = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;

/** How far each badge of a centred row stands from the middle of that row. */
function offTheMiddle(badges: readonly Element[]): number[] {
  return badges.flatMap((badge) => {
    const row = badge.parentElement;
    if (!row) return [];
    const { alignItems, display, flexDirection } = getComputedStyle(row);
    const centred = display.endsWith('flex') && alignItems === 'center';
    if (!centred || flexDirection !== 'row') return [];
    const [own, line] = [badge, row].map((element) => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    });
    return [Math.round((own ?? 0) - (line ?? 0))];
  });
}

// regression: badges-stand-above-the-middle-of-their-line
test('storybook integration: a badge stands in the middle of the line it belongs to', async ({
  page,
}) => {
  for (const size of SIZES)
    for (const story of SCREENS) {
      await page.setViewportSize(size);
      await page.goto(`/iframe.html?id=${story}&viewMode=story`);
      await expect(page.locator('#storybook-root')).toHaveAttribute(
        'data-story-ready',
        'true'
      );
      const badges = page.locator('[data-component="Badge"]:visible');
      const distances = await badges.evaluateAll(offTheMiddle);
      const place = `${story} at ${size.width}x${size.height}`;
      expect(distances.length, place).toBeGreaterThan(0);
      expect(Math.max(...distances.map(Math.abs)), place).toBeLessThan(2);
    }
});
