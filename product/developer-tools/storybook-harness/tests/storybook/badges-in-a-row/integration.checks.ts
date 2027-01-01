import {
  type BrowserStage1DomBundle,
  buildStage1DomProbeScript,
} from '@product/ui-quality-shared/browser-probes';
import { evaluateRenderedContrast } from '@product/ui-quality-shared/contrast';
import sharp from 'sharp';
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

const TINTED_BADGES = [
  ['profile-match-leaderboard--tied-leaders', 390, '#1', 2],
  ['screens-space-device-control--guest-host-offline', 390, 'Paused', 1],
  ['screens-space-device-control--guest-offline', 390, 'Offline', 1],
  ['screens-space-device-control--guest-mirror-offline', 390, 'Spectating', 1],
  ['screens-game-sessions-stage--away-at-bigger-table', 1440, 'Away', 1],
  ['screens-game-sessions-stage--stand-in', 1440, 'Stand-in bot', 1],
  ['screens-matchmaking-live-match--fleet-ready', 1440, 'Ready', 1],
] as const;

for (const theme of ['dark', 'light']) {
  test(`storybook integration: badges stay readable on highlighted rows and notices in ${theme}`, async ({
    page,
  }) => {
    for (const [story, width, label, count] of TINTED_BADGES) {
      const height = 844;
      await page.setViewportSize({ width, height });
      await page.goto(
        `/iframe.html?id=${story}&viewMode=story&globals=theme:${theme}`
      );
      await expect(page.locator('#storybook-root')).toHaveAttribute(
        'data-story-ready',
        'true'
      );
      await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
      await page.evaluate(() => document.fonts.ready);
      const { textSamples } = await page.evaluate<BrowserStage1DomBundle>(
        buildStage1DomProbeScript(width, height)
      );
      const badges = textSamples.filter((sample) => sample.text === label);
      expect(badges, story).toHaveLength(count);
      const data = await sharp(await page.screenshot({ scale: 'css' }))
        .ensureAlpha()
        .raw()
        .toBuffer();
      expect(
        evaluateRenderedContrast({ width, height, data }, badges),
        story
      ).toEqual([]);
    }
  });
}
