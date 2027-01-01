import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { setCurrentStory } from '../story-channel';

test.use({ trace: 'retain-on-failure' });

const SEQUENCES = {
  'game session': [
    'screens-game-sessions-stage--no-moves-yet',
    'screens-game-sessions-stage--your-turn',
    'screens-game-sessions-stage--opponents-turn',
    'screens-game-sessions-stage--connection-needed',
    'screens-game-sessions-stage--choice-refused',
    'screens-game-sessions-stage--draw-offered',
    'screens-game-sessions-stage--long-record',
    'screens-game-sessions-result--you-win',
    'screens-game-sessions-result--draw',
  ],
  'timed game session': [
    'screens-game-sessions-stage--timed',
    'screens-game-sessions-stage--timed-opponents-turn',
  ],
  matchmaking: [
    'screens-matchmaking-stage--no-moves-yet',
    'screens-matchmaking-stage--matched',
    'screens-matchmaking-stage--offer-draw-now',
    'screens-matchmaking-stage--draw-offered',
    'screens-matchmaking-stage--offline',
    'screens-matchmaking-stage--command-refused',
    'screens-matchmaking-result--after-the-game',
    'screens-matchmaking-result--rematch-offered',
  ],
} as const;

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
] as const;

type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
  barY: number;
  barHeight: number;
};

async function ready(page: Page): Promise<void> {
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function boardRect(page: Page): Promise<Rect> {
  return page.evaluate(() => {
    const board = document.querySelector('[data-game-board]');
    if (!board) throw new Error('Missing the board');
    const rect = board.getBoundingClientRect();
    const bar = document
      .querySelector('[data-game-slot="controls"]')
      ?.getBoundingClientRect();
    if (!bar) throw new Error('Missing the action bar');
    const beside = bar.x >= rect.right;
    return {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      barY: beside ? 0 : Math.round(bar.y),
      barHeight: beside ? 0 : Math.round(bar.height),
    };
  });
}

async function switchTo(page: Page, storyId: string): Promise<void> {
  await setCurrentStory(page, storyId);
  await ready(page);
}

test('the public trick keeps all four names and played cards readable at 320×454', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await page.goto(
    '/iframe.html?id=screens-game-sessions-stage--four-seats&viewMode=story'
  );
  await ready(page);
  const trick = page.getByRole('group', { name: 'Last trick' });
  const names = trick.locator('section[data-position] > :first-child');
  await expect(names).toHaveCount(4);
  for (const name of await names.all()) {
    await expect(name).toBeInViewport({ ratio: 1 });
    const metrics = await name.evaluate((label) => ({
      clipped: label.scrollWidth > label.clientWidth,
      height: label.getBoundingClientRect().height,
    }));
    expect(metrics.clipped).toBe(false);
    expect(metrics.height).toBeGreaterThanOrEqual(16);
  }
  const cards = trick.getByRole('img', { name: /of clubs/ });
  await expect(cards).toHaveCount(4);
  for (const card of await cards.all()) {
    await expect(card).toBeInViewport({ ratio: 1 });
  }
});

async function expectFeedbackClear(page: Page) {
  const message = page.locator('[data-game-board-feedback]');
  await expect(message).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      message.evaluate((line) => {
        const frame = line.parentElement;
        const area = frame?.getBoundingClientRect();
        const board = frame
          ?.querySelector('[data-game-surface]')
          ?.getBoundingClientRect();
        const text = line.getBoundingClientRect();
        return (
          !!area &&
          !!board &&
          text.top >= board.bottom &&
          text.bottom <= area.bottom
        );
      })
    )
    .toBe(true);
}

async function expectTurnNotice(page: Page) {
  const message = page.locator('[data-game-board-feedback]');
  await expect(message).toHaveAttribute('data-edge', 'turn');
  await expect(message.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      message.evaluate((line) => {
        const stage = line.closest('[data-game-board-stage]');
        const board = stage
          ?.querySelector('[data-game-surface]')
          ?.getBoundingClientRect();
        const status = stage
          ?.querySelector('[data-game-information]')
          ?.getBoundingClientRect();
        const notice = line.getBoundingClientRect();
        return (
          !!board &&
          !!status &&
          notice.left >= status.left &&
          notice.right <= status.right &&
          notice.top >= status.top &&
          notice.bottom <= status.bottom &&
          (notice.bottom <= board.top || notice.left >= board.right)
        );
      })
    )
    .toBe(true);
}

for (const state of ['choice-refused', 'long-content']) {
  test(`the ${state} notice uses free space without moving the rack`, async ({
    page,
  }) => {
    const phone = { width: 390, height: 844 };
    await page.setViewportSize(phone);
    await page.goto(
      '/iframe.html?id=screens-game-sessions-stage--choice-retried&viewMode=story'
    );
    await ready(page);
    const board = page.locator('[data-game-surface]');
    await expect(board).toBeVisible();
    const starting = await board.boundingBox();
    await switchTo(page, `screens-game-sessions-stage--${state}`);
    await expectFeedbackClear(page);
    expect(await board.boundingBox()).toEqual(starting);
    for (const compact of [
      { width: 320, height: 568 },
      { width: 320, height: 454 },
      { width: 568, height: 320 },
    ]) {
      await page.setViewportSize(compact);
      await expectTurnNotice(page);
    }
    await page.setViewportSize(phone);
    await expectFeedbackClear(page);
    expect(await board.boundingBox()).toEqual(starting);
    await switchTo(page, 'screens-game-sessions-stage--choice-retried');
    await expect(page.locator('[data-game-board-feedback]')).toHaveCount(0);
    expect(await board.boundingBox()).toEqual(starting);
  });
}

// regression: stage-board-pushed-by-notice
test('storybook integration: stage stability 390 keeps the board in place when a notice appears', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-game-sessions-stage--your-turn&viewMode=story'
  );
  await ready(page);
  await expect(page.getByTestId('game-session-connection-needed')).toHaveCount(
    0
  );
  const before = await boardRect(page);
  expect(before).toMatchObject({ x: 0, width: 390 });
  await switchTo(page, 'screens-game-sessions-stage--connection-needed');
  await expect(
    page.getByTestId('game-session-connection-needed')
  ).toBeVisible();
  await expect(
    page.getByRole('status', {
      name: 'On this device. Changes sync when connected.',
    })
  ).toBeVisible();
  await expect(page.getByTestId('game-session-connection-needed')).toHaveText(
    'Moves in this game need a connection.'
  );
  expect(await boardRect(page)).toEqual(before);
});

// regression: stage-board-moves-on-result
// regression: game-controls-bar-shrinks-without-keys
test('storybook integration: stage stability 390 keeps the board in place when the result card shows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-game-sessions-stage--your-turn&viewMode=story'
  );
  await ready(page);
  await expect(page.getByRole('dialog', { name: 'Game over' })).toHaveCount(0);
  const before = await boardRect(page);
  expect(before).toMatchObject({ x: 0, width: 390 });
  await switchTo(page, 'screens-game-sessions-result--you-win');
  await expect(page.getByRole('dialog', { name: 'Game over' })).toBeVisible();
  expect(await boardRect(page)).toEqual(before);
});

// regression: matchmaking-result-board-moves-up
test('storybook integration: stage stability 390 keeps a matched board in place when the game ends', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-matchmaking-stage--no-moves-yet&viewMode=story'
  );
  await ready(page);
  const before = await boardRect(page);
  await switchTo(page, 'screens-matchmaking-result--after-the-game');
  await expect(page.getByRole('dialog', { name: 'Game over' })).toBeVisible();
  expect(await boardRect(page)).toEqual(before);
});

for (const viewport of VIEWPORTS)
  for (const [mode, stories] of Object.entries(SEQUENCES))
    test(`storybook integration: stage stability ${mode} ${viewport.width} keeps the board where it is through the game`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const [first, ...rest] = stories;
      await page.goto(`/iframe.html?id=${first}&viewMode=story`);
      await ready(page);
      const start = await boardRect(page);
      if (viewport.width < 768) {
        expect(start.x).toBe(0);
        expect(start.width).toBe(viewport.width);
      }
      for (const story of rest) {
        await switchTo(page, story);
        expect({ story, ...(await boardRect(page)) }).toEqual({
          story,
          ...start,
        });
        if (
          story === 'screens-matchmaking-result--rematch-offered' &&
          viewport.width === 844
        ) {
          const decline = page
            .locator('[data-game-slot="controls"]')
            .getByTestId('multiplayer-decline-rematch');
          await expect(decline).toBeAttached();
          await expect(decline).toBeHidden();
          await page.getByTestId('game-result-close').click();
          await expect(decline).toBeInViewport({ ratio: 1 });
          await expect(decline).toBeEnabled();
          expect(await boardRect(page)).toEqual(start);
        }
      }
    });

test('storybook integration: stage stability keeps the puzzle allowance in place before the first move', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 757 });
  await page.goto(
    '/iframe.html?id=screens-puzzle-feed-stage--solving&args=allowanceLabel:10%20rated%20puzzles%20remaining%20today&viewMode=story'
  );
  await ready(page);
  const allowance = page.getByTestId('puzzle-feed-remaining-today');
  await expect(allowance).toBeInViewport({ ratio: 1 });
  const before = await allowance.boundingBox();
  const timeline = page.locator('[data-component="PuzzleTimeline"]');
  await expect(timeline).not.toBeEmpty();
  await timeline.evaluate((element) => element.replaceChildren());
  expect(await allowance.boundingBox()).toEqual(before);
});

test('storybook integration: stage stability holds the game facts between the phone controls as the objective changes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 757 });
  await page.goto(
    '/iframe.html?id=screens-games-quoridor-classic--your-turn&viewMode=story'
  );
  await ready(page);
  const facts = page.locator('[data-game-facts]');
  const terms = facts.locator('[data-component="GameFacts"]');
  await expect(terms).toBeInViewport({ ratio: 1 });
  const before = await facts.boundingBox();
  const rating = terms.getByTestId('game-session-unrated');
  await expect(rating).toBeVisible();
  const ratingBefore = await rating.boundingBox();
  const target = terms.getByTestId('game-session-target');
  const classic = '9×9 · 10 walls each · Reach the opposite row';
  await expect(target).toHaveText(classic);
  for (const label of ['9×9 · 5 walls each · Reach the hill', classic]) {
    await target.evaluate((element, value) => {
      element.textContent = value;
    }, label);
    expect(await facts.boundingBox()).toEqual(before);
    expect(await terms.boundingBox()).toEqual(before);
    expect(await rating.boundingBox()).toEqual(ratingBefore);
  }
});
