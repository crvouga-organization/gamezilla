import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

const screens = [
  'space-person-menu--add-bot',
  'screens-space-home--host-choosing',
  'screens-game-sessions-setup--host-ready-to-start',
  'screens-game-sessions-setup--bot-table',
  'screens-game-sessions-home--play-bot',
  'screens-game-sessions-stage--against-bot',
  'screens-game-sessions-result--bot-opponent',
  'screens-history-replay--bot-opponent',
  'screens-puzzle-feed-stage--hint',
  'screens-puzzle-feed-result--solved',
];

for (const id of screens) {
  for (const width of [390, 1280]) {
    test(`mascot-review ${id} ${width}`, async ({ page }, info) => {
      try {
        await verifyStoryScenario(page, id, {
          width,
          height: width === 390 ? 844 : 800,
          suffix: '',
          globals: { spaceViewpoint: 'host' },
        });
      } finally {
        await page.screenshot({ path: info.outputPath(`${id}--${width}.png`) });
      }
      const portrait = page
        .locator('#storybook-root svg[data-art="robot"]:visible')
        .first();
      await expect(portrait).toBeVisible();
      if (id === 'screens-game-sessions-stage--against-bot') {
        const bars = page.getByTestId(/^game-session-(white|black)$/);
        for (const [index, bar] of (await bars.all()).entries()) {
          await bar.screenshot({
            path: info.outputPath(`seat-${index}--${width}.png`),
          });
        }
      }
      if (id === 'screens-puzzle-feed-stage--hint') {
        await expect(portrait).toHaveAttribute('width', '64');
        const companion = page
          .locator('[data-component="CompanionFace"]:visible')
          .first();
        await expect(companion.locator('[data-robot-expression]')).toBeHidden();
        await expect(companion.locator('[data-eye]')).toHaveCount(2);
        await companion.screenshot({
          path: info.outputPath(`companion--${width}.png`),
        });
      }
    });
  }
}
