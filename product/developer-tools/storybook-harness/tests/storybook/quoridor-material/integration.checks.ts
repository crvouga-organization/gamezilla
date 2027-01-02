import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

const stories = [
  'screens-games-quoridor-classic--your-turn',
  'screens-games-quoridor-classic--place-a-wall',
  'screens-games-quoridor-hill--four-player-round',
  'games-shared-game-tile--quoridor-icon',
];

for (const width of [390, 1280]) {
  for (const story of stories) {
    test(`quoridor-material-evidence ${story} ${width}`, async ({
      page,
    }, info) => {
      await verifyStoryScenario(page, story, {
        width,
        height: 844,
        suffix: '',
        globals: {},
      });
      const root = page.locator('#storybook-root');
      await expect(root).toBeVisible();
      if (story.endsWith('hill--four-player-round')) {
        await expect(root.locator('[data-game-slot="companion"]')).toHaveCount(
          0
        );
      }
      await page.screenshot({
        path: info.outputPath(`${story}-${width}.png`),
        fullPage: true,
      });
      if (story.includes('game-tile')) {
        const icons = root.locator('[data-component="GameTile"]');
        await expect(icons).toHaveCount(2);
        for (const size of ['md', 'hero']) {
          await root
            .locator(`[data-component="GameTile"][data-size="${size}"]`)
            .screenshot({
              path: info.outputPath(`quoridor-icon-${size}-${width}.png`),
            });
        }
      }
    });
  }
}

// regression: quoridor-coordinate-guidance-clips-board
test('quoridor-material-evidence Classic coordinates stay visible at 390x844', async ({
  page,
}) => {
  await verifyStoryScenario(
    page,
    'screens-games-quoridor-classic--place-a-wall',
    {
      width: 390,
      height: 844,
      suffix: '',
      globals: {},
    }
  );
});

// regression: quoridor-hill-toolbar-wrap-clips-picker
test('quoridor-material-evidence Hill coordinates stay visible at 390x844', async ({
  page,
}) => {
  await verifyStoryScenario(
    page,
    'screens-games-quoridor-hill--four-player-round',
    {
      width: 390,
      height: 844,
      suffix: '',
      globals: {},
    }
  );
});

function pawnSeals(court: Element) {
  return ['one', 'two'].map((id) => {
    const face = court.querySelector(`[data-identity="${id}"] > span`);
    if (!face) throw new Error('Missing pawn ' + id);
    const mark = getComputedStyle(face, '::before');
    return [
      getComputedStyle(face).backgroundColor,
      mark.backgroundColor,
      mark.clipPath,
    ];
  });
}

test('Classic pawns keep cut-out seals and both emblem sizes draw the same walls and pawn', async ({
  page,
}) => {
  const scenario = { width: 390, height: 844, suffix: '', globals: {} };
  await verifyStoryScenario(
    page,
    'screens-games-quoridor-classic--your-turn',
    scenario
  );
  const seals = await page
    .locator('[data-board-theme="quoridor"]')
    .evaluate(pawnSeals);
  expect(seals[0]).not.toEqual(seals[1]);
  for (const seal of seals) expect(seal[2]).not.toBe('none');
  await verifyStoryScenario(
    page,
    'games-shared-game-tile--quoridor-icon',
    scenario
  );
  const emblems = page.locator('[data-motif="walls"] svg[data-art="quoridor"]');
  await expect(emblems).toHaveCount(2);
  const [small, large] = await emblems.evaluateAll((drawings) =>
    drawings.map((drawing) => drawing.innerHTML)
  );
  expect(small).toBe(large);
  await expect(emblems.first().locator('path')).toHaveCount(3);
});
