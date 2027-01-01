import { readFileSync } from 'node:fs';
import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

function imageSource(name: 'robot' | 'robot-visor') {
  const file = new URL(
    `../../../../../../platform/ui/ui-client/assets/illustrations/${name}.webp`,
    import.meta.url
  );
  return `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
}

const robotSource = imageSource('robot');
const visorSource = imageSource('robot-visor');

const screens = [
  'space-person-menu--add-bot',
  'screens-game-home--shared-choices',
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
        .locator(`#storybook-root img[src="${robotSource}"]:visible`)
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
        const visor = await companion.evaluate(
          (face) => getComputedStyle(face, '::before').backgroundImage
        );
        expect(visor).toContain(visorSource);
        await companion.screenshot({
          path: info.outputPath(`companion--${width}.png`),
        });
      }
    });
  }
}
