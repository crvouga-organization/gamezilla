import { expect, test } from '../../storybook/browser-test';
import { visualScenarios } from '../../storybook/scenarios';
import { readStoryIndex } from './story-index';
import { verifyStoryScenario } from './verify-story-scenario';

const index = readStoryIndex(
  new URL('../../.cache/storybook/index.json', import.meta.url)
);

// regression: chess-puzzle-board-shifts-on-outcome
test('screens-games-chess-puzzle--wrong-move-recovery regression chess-puzzle-board-shifts-on-outcome', async ({
  page,
}) => {
  const story =
    index.entries['screens-games-chess-puzzle--wrong-move-recovery'];
  if (!story) throw new Error('Missing literal regression story');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: chess-puzzle-board-shifts-on-outcome
test('screens-games-chess-puzzle--wrong-move-recovery 359 regression chess-puzzle-board-shifts-on-outcome', async ({
  page,
}) => {
  await page.setViewportSize({ width: 359, height: 640 });
  await page.goto(
    '/iframe.html?id=screens-games-chess-puzzle--wrong-move-recovery&viewMode=story&globals=theme:light;safeArea:iphone'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await expect(page.getByText('Puzzle solved!')).toBeVisible();
});

// regression: quoridor-retry-touch-target-too-small
test('screens-games-quoridor-review--step-through-missed-moves 320 regression quoridor-retry-touch-target-too-small', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(
    '/iframe.html?id=screens-games-quoridor-review--step-through-missed-moves&viewMode=story&globals=theme:light;safeArea:none'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const cells = page.locator(
    '[role="dialog"] button[data-testid^="game-session-board-retry-action-"]'
  );
  await expect(cells).toHaveCount(81);
  const boxes = await cells.evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    })
  );
  expect(boxes.every((box) => box.width >= 24 && box.height >= 24)).toBe(true);
});

// regression: chess-puzzle-phone-board-too-small
test('screens-games-chess-puzzle--keyboard-help regression chess-puzzle-phone-board-too-small', async ({
  page,
}) => {
  const story = index.entries['screens-games-chess-puzzle--keyboard-help'];
  if (!story) throw new Error('Missing literal regression story');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: hearts-unavailable-cards-subtle
test('screens-games-hearts-board--your-turn-to-play regression hearts-unavailable-cards-subtle', async ({
  page,
}) => {
  const story = index.entries['screens-games-hearts-board--your-turn-to-play'];
  if (!story) throw new Error('Missing literal regression story');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: quoridor-phone-toolbar-four-pixel-wrap
// regression: quoridor-spatial-task-too-small
test('screens-games-quoridor-hill--precise-coordinates regression quoridor-spatial-task-too-small', async ({
  page,
}) => {
  const story =
    index.entries['screens-games-quoridor-hill--precise-coordinates'];
  if (!story) throw new Error('Missing literal regression story');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: shared-board-long-name-rail
test('screens-game-sessions-stage-board-priority--long-name-rail regression shared-board-long-name-rail', async ({
  page,
}) => {
  const story =
    index.entries['screens-game-sessions-stage-board-priority--long-name-rail'];
  if (!story) throw new Error('Missing literal regression story');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: shared-board-chip-facts-wrap-extra-row
// regression: shared-board-metadata-height
test('screens-game-sessions-stage-board-priority--four-players regression shared-board-metadata-height', async ({
  page,
}) => {
  const story =
    index.entries['screens-game-sessions-stage-board-priority--four-players'];
  if (!story) throw new Error('Missing literal regression story');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: sokoban-story-restart-primary
test('screens-games-sokoban-puzzle--in-progress regression sokoban-story-restart-primary', async ({
  page,
}) => {
  const story = index.entries['screens-games-sokoban-puzzle--in-progress'];
  if (!story) throw new Error('Missing literal regression story');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: shared-board-desktop-rail-crowds-board
test('screens-game-sessions-stage-board-priority--two-players regression shared-board-desktop-rail-crowds-board', async ({
  page,
}) => {
  const story =
    index.entries['screens-game-sessions-stage-board-priority--two-players'];
  if (!story) throw new Error('Missing literal two-player regression');
  const scenario = visualScenarios(story).find((item) => item.width === 1440);
  if (!scenario) throw new Error('Missing desktop scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: sokoban-history-forgets-saved-completion
test('screens-games-sokoban-puzzle--corner-recovery regression sokoban-history-forgets-saved-completion', async ({
  page,
}) => {
  const story = index.entries['screens-games-sokoban-puzzle--corner-recovery'];
  if (!story) throw new Error('Missing literal saved completion regression');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: card-table-pass-prompt-covers-direction
test('storybook integration: product-cardtable--states regression card-table-pass-prompt-covers-direction', async ({
  page,
}) => {
  const story = index.entries['product-cardtable--states'];
  if (!story) throw new Error('Missing literal card table regression');
  const scenario = visualScenarios(story).find((item) => item.width === 390);
  if (!scenario) throw new Error('Missing phone scenario');
  await verifyStoryScenario(page, story.id, scenario);
});

// regression: battleship-desktop-target-tools-below-viewport
test('screens-games-battleship-board--correct-target-before-firing regression battleship-desktop-target-tools-below-viewport', async ({
  page,
}) => {
  const story =
    index.entries[
      'screens-games-battleship-board--correct-target-before-firing'
    ];
  if (!story) throw new Error('Missing literal desktop targeting regression');
  const scenario = visualScenarios(story).find((item) => item.width === 1440);
  if (!scenario) throw new Error('Missing desktop scenario');
  await verifyStoryScenario(page, story.id, scenario);
});
