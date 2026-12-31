import type { Page } from '@playwright/test';
import { expect, test } from '../../storybook/browser-test';
import { visualScenarios } from '../../storybook/scenarios';
import {
  storyIndex as index,
  verifyBoardRegression,
} from './board-regression-verifier';
import './board-regressions-follow-up.checks.ts';
import './board-regressions-games.checks.ts';
import './board-regressions-layout-fixes.checks.ts';
import { verifyStoryScenario } from './verify-story-scenario';

const pinnedExamples = new Set([
  'primitives-sparkline--states dark',
  'product-cardtable--states dark',
  'product-bug-report--describe-and-send dark',
  'screens-matchmaking-result--open-moves dark',
  'screens-puzzle-feed-result--unrated dark',
  'screens-puzzle-feed-import--open-source dark-1440',
  'product-bug-report-surface--pinned-and-marked-up dark',
  'screens-games-light-cycles-stage--round-over dark-1440',
  'screens-games-battleship-review--replay-moves dark',
  'screens-games-pong-stage--arcade-recap dark',
  'primitives-screenmirror--phone dark',
]);
for (const story of Object.values(index.entries).filter(
  (e) => e.type === 'story'
)) {
  for (const scenario of visualScenarios(story)) {
    const { suffix } = scenario;
    if (pinnedExamples.has(`${story.id} dark${suffix}`)) continue;
    test(`${story.id} dark${suffix}`, async ({ page }) => {
      await verifyStoryScenario(page, story.id, scenario);
    });
  }
}

async function verifyPinned(page: Page, id: string, width: number) {
  const story = index.entries[id];
  if (!story) throw new Error(`Missing story ${id}`);
  const scenario = visualScenarios(story).find(
    (candidate) => candidate.width === width
  );
  if (!scenario) throw new Error(`Missing ${width}px scenario of ${id}`);
  await verifyStoryScenario(page, id, scenario);
}

// regression: bug-report-screenshot-and-pin-controls-unusable
test('product-bug-report-surface--pinned-and-marked-up dark', async ({
  page,
}) => {
  await verifyPinned(
    page,
    'product-bug-report-surface--pinned-and-marked-up',
    390
  );
});

// regression: light-cycles-crash-marker-took-the-follow-tap
test('screens-games-light-cycles-stage--round-over dark-1440', async ({
  page,
}) => {
  await verifyPinned(
    page,
    'screens-games-light-cycles-stage--round-over',
    1440
  );
});

// regression: storybook-ubuntu-renderer-baselines
test('primitives-sparkline--states dark', async ({ page }) => {
  const story = index.entries['primitives-sparkline--states'];
  if (!story) throw new Error('Missing Sparkline states story');
  const scenario = visualScenarios(story).find(
    (candidate) => candidate.width === 390
  );
  if (!scenario) throw new Error('Missing Sparkline dark 390px scenario');
  await verifyStoryScenario(page, 'primitives-sparkline--states', scenario);
});

// regression: desktop-puzzle-import-story-loses-screen
test('screens-puzzle-feed-import--open-source dark-1440', async ({ page }) => {
  await verifyBoardRegression(
    page,
    'screens-puzzle-feed-import--open-source',
    1440
  );
  await expect(page.getByTestId('puzzle-source-saved')).toBeVisible();
  await expect(page.locator('[data-component="AppBar"]')).toHaveCount(0);
});

// regression: matchmaking-result-story-closed-record
test('screens-matchmaking-result--open-moves dark', async ({ page }, info) => {
  await verifyBoardRegression(
    page,
    'screens-matchmaking-result--open-moves',
    390
  );
  await page.getByTestId('multiplayer-open-record').click();
  await expect(
    page.getByTestId('multiplayer-copy-final-position')
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('finished-game-record.png') });
});

test('storybook integration: product-bug-report--describe-and-send dark', async ({
  page,
}, info) => {
  await verifyBoardRegression(
    page,
    'product-bug-report--describe-and-send',
    390
  );
  await expect(
    page.getByRole('textbox', { name: 'Your feedback' })
  ).toHaveValue('It froze');
  await page.screenshot({
    path: info.outputPath('feedback-draft.png'),
    fullPage: true,
  });
});

// regression: puzzle-result-details-inaccessible-by-keyboard
test('storybook integration: screens-puzzle-feed-result--unrated dark', async ({
  page,
}) => {
  await verifyBoardRegression(page, 'screens-puzzle-feed-result--unrated', 390);
});

// regression: nightly-battleship-replay-resizes-board
test('screens-games-battleship-review--replay-moves dark', async ({ page }) => {
  await verifyPinned(
    page,
    'screens-games-battleship-review--replay-moves',
    390
  );
});

// regression: nightly-pong-activity-text-shift
test('screens-games-pong-stage--arcade-recap dark', async ({ page }) => {
  await verifyPinned(page, 'screens-games-pong-stage--arcade-recap', 390);
});

// regression: nightly-screenmirror-srcdoc-init-script
test('primitives-screenmirror--phone dark', async ({ page }) => {
  await verifyPinned(page, 'primitives-screenmirror--phone', 390);
});
