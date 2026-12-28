import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { expectUsableGeometry } from '../geometry-check';

type Move = (page: Page) => Promise<void>;
const tap =
  (id: string): Move =>
  (page) =>
    page.getByTestId(id).click();
const pawn = tap('practice-board-action-e2');

async function openingWord(page: Page) {
  for (const [tile, cell] of [
    [11, 'g8'],
    [0, 'h8'],
    [80, 'i8'],
  ] as const) {
    await page.getByTestId(`word-tiles-puzzle-rack-${tile}`).click();
    await page.getByTestId(`word-tiles-puzzle-cell-${cell}`).click();
  }
  await page.getByTestId('word-tiles-puzzle-submit').click();
}
async function firstPath(page: Page) {
  const cell = (index: number) =>
    page.getByTestId(`numberlink-board-cell-${index}`);
  await cell(0).press('Enter');
  await cell(0).press('ArrowRight');
  await cell(1).press('ArrowRight');
  await cell(2).press('Enter');
}
const ride = (page: Page) =>
  page.getByTestId('practice-board-arena').press('ArrowUp');
const moves: Record<string, Move> = {
  quoridor: pawn,
  'quoridor-four': pawn,
  'quoridor-hill': pawn,
  'connect-four': tap('practice-board-column-4'),
  chess: async (page) => {
    await page.getByTestId('practice-board-square-e2').press('Enter');
    await page.getByTestId('practice-board-square-e4').press('Enter');
  },
  battleship: async (page) => {
    const destroyer = page.getByTestId('practice-board-cell-a9');
    await destroyer.click();
    await destroyer.click();
  },
  hearts: tap('practice-board-card-2C'),
  pong: (page) => page.getByTestId('practice-board').press('ArrowUp'),
  sokoban: (page) =>
    page
      .getByRole('button', { name: 'Walk to C2: floor', exact: true })
      .click(),
  numberlink: firstPath,
  'light-cycles': ride,
  'light-cycles-3': ride,
  'light-cycles-4': ride,
  'word-tiles': openingWord,
  'word-tiles-3': openingWord,
  'word-tiles-4': openingWord,
};

test('storybook integration: Word Tiles lesson actions fit in short landscape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 360 });
  await page.goto(
    '/iframe.html?id=screens-game-home-how-to-play--game-9-first-lesson&viewMode=story'
  );
  await expect(page.getByTestId('practice-prompt')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByTestId('word-tiles-puzzle-submit')).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByRole('button', { name: /Recall/ })).toBeInViewport({
    ratio: 1,
  });
  await openingWord(page);
  await expect(page.getByTestId('practice-next')).toBeEnabled();
});

for (const [id, move] of Object.entries(moves)) {
  test(`storybook integration: guided practice in ${id}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(
      `/iframe.html?id=screens-game-home-how-to-play--first-move&args=gameId:${id}&viewMode=story`
    );
    const prompt = page.getByTestId('practice-prompt');
    await expect(prompt).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = await prompt.innerText();
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`${id}-before.png`) });
    await move(page);
    await expect(page.getByTestId('practice-next')).toBeEnabled();
    await expect(prompt).not.toHaveText(before);
    await prompt.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`${id}-after.png`) });
  });
}

for (const [width, height] of [
  [360, 640],
  [1280, 800],
] as const) {
  test(`storybook integration: spectator lesson details stay reachable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(
      '/iframe.html?id=screens-game-home-how-to-play--spectating-lesson-complete&viewMode=story'
    );
    await expect(page.getByTestId('practice-waiting')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expectUsableGeometry(page);
    const details = page.getByTestId('practice-details');
    await expect(details).toBeInViewport({ ratio: 1 });
    const stage = page.locator('[data-game-slot="stage"]');
    const before = await stage.boundingBox();
    expect(before).not.toBeNull();
    for (
      let i = 0;
      i < 20 &&
      !(await details.evaluate((el) => el === document.activeElement));
      i++
    )
      await page.keyboard.press('Tab');
    await expect(details).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('practice-explanation')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(details).toBeFocused();
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
    expect(await stage.boundingBox()).toEqual(before);
  });
}

for (const [width, height] of [
  [390, 844],
  [1280, 800],
] as const) {
  test(`storybook integration: retry and advance on the same lesson stage at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const course = '/iframe.html?id=screens-game-home-how-to-play--syllabus';
    const args = '&args=gameId:connect-four&viewMode=story';
    const ui = (id: string) => page.getByTestId('practice-' + id);
    await page.goto(course + args);
    await ui('continue').press('Enter');
    const move = ui('board-column-4');
    await expect(move).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const stage = page.locator('[data-game-slot="stage"]');
    const before = await stage.boundingBox();
    expect(before).not.toBeNull();
    await move.press('Enter');
    await expect(ui('next')).toBeFocused();
    await expect(ui('next')).toBeInViewport({ ratio: 1 });
    await expect(ui('complete-dialog')).toHaveCount(0);
    expect(await stage.boundingBox()).toEqual(before);
    await ui('retry').press('Enter');
    await expect(ui('next')).toHaveCount(0);
    await move.press('Enter');
    await ui('next').press('Enter');
    await expect(ui('prompt')).toContainText('Three red discs');
    expect(await stage.boundingBox()).toEqual(before);
    await ui('syllabus').press('Enter');
    await expect(ui('lesson-1')).toHaveAttribute('data-state', 'done');
    await page.goto(course + '-course-complete' + args);
    await ui('lesson-1').press('Enter');
    await move.press('Enter');
    await expect(ui('next')).toHaveText('Done');
    await ui('next').press('Enter');
    await expect(page.getByTestId('game-choice-how-to-play')).toBeVisible();
  });
}
