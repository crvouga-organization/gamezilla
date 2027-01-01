import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

test.use({ hasTouch: true });

type Screen = readonly [width: number, height: number];

const REPLAY = 'screens-history-replay--';

async function show(page: Page, story: string, [width, height]: Screen) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${REPLAY}${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function boardWidth(page: Page, screen: Screen) {
  await show(page, 'mid-game', screen);
  const box = await page.locator('[data-board-drawing]').boundingBox();
  if (!box) throw new Error('Expected the board of the replay');
  return box.width;
}

// regression: replay-hides-which-move-is-shown
test('storybook integration: a replay says which move it shows on phones and tablets', async ({
  page,
}) => {
  for (const screen of [
    [320, 568],
    [375, 553],
    [390, 480],
    [414, 714],
    [768, 1024],
  ] as const) {
    await show(page, 'mid-game', screen);
    for (const words of ['Move 3 of 7', 'Column 4'])
      await expect(
        page
          .getByTestId('game-history-review-move')
          .getByText(words, { exact: true })
      ).toBeInViewport({ ratio: 0.99 });
  }
});

// regression: replay-board-shrinks-on-small-phones
test('storybook integration: the board of a replay uses the room of a small phone', async ({
  page,
}) => {
  let shorter = 0;
  for (const height of [480, 500, 553, 568, 570, 600]) {
    const width = await boardWidth(page, [375, height]);
    expect(width, `375x${height}`).toBeGreaterThan(shorter - 1);
    shorter = width;
  }
  expect(await boardWidth(page, [375, 553])).toBeGreaterThan(300);
});

test('storybook integration: phone replay keeps the chosen turn and controls reachable in RTL and at 200% text', async ({
  page,
}) => {
  await show(page, 'journey', [320, 568]);
  await page.getByTestId('game-history-record').tap();
  const shown = page.getByTestId('game-history-review-move');
  const back = page.getByRole('button', { name: /Previous move/ });
  const final = page.getByTestId('game-history-review-move-7');
  const board = page.locator('[data-board-drawing]');
  for (const [width, height, scale] of [
    [320, 568, '100%'],
    [375, 553, '200%'],
    [320, 454, '200%'],
    [375, 454, '200%'],
    [320, 480, '200%'],
    [768, 512, '200%'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.dir = 'rtl';
      document.documentElement.style.fontSize = size;
    }, scale);
    await expect(shown.getByText('Move 7 of 7')).toBeInViewport({
      ratio: 0.99,
    });
    await expect(final).toBeInViewport({ ratio: 0.99 });
    await expect(
      page.getByTestId('game-history-review-players')
    ).toBeInViewport({ ratio: 0.99 });
    if (height < 512) {
      await expect(
        page.locator('[data-screen-intro] button').first()
      ).toBeInViewport({ ratio: 0.99 });
      await expect(page.locator('[data-game-slot="companion"]')).toBeInViewport(
        { ratio: 0.99 }
      );
      await expect(board).toBeInViewport({ ratio: 0.99 });
    }
    await board.scrollIntoViewIfNeeded();
    await expect(board).toBeInViewport({ ratio: 0.99 });
    await back.scrollIntoViewIfNeeded();
    await expect(back).toBeInViewport({ ratio: 0.99 });
    await back.tap();
    await expect(shown.getByText('Move 6 of 7')).toBeInViewport({
      ratio: 0.99,
    });
    await expect(shown.getByText('Column 3')).toBeInViewport({ ratio: 0.99 });
    await final.press('Enter');
    await expect(shown.getByText('Move 7 of 7')).toBeVisible();
  }
});

test('storybook integration: a long replay keeps both players and the selected move when changing screen size', async ({
  page,
}) => {
  await show(page, 'long-game', [320, 568]);
  const players = page.getByTestId('game-history-review-players');
  const shown = page.getByTestId('game-history-review-move');
  await expect(players).toContainText('avery_the_extraordinarily_patient');
  await expect(players).toContainText('jordan_plays_every_single_evening');
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [1280, 720],
    [360, 568],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(players).toBeInViewport({ ratio: 0.99 });
    await expect(shown.getByText('Move 11 of 20')).toBeInViewport({
      ratio: 0.99,
    });
    await expect(shown.getByText('Column 2')).toBeInViewport({ ratio: 0.99 });
    await expect(
      page.getByTestId('game-history-review-move-11')
    ).toBeInViewport({ ratio: 0.99 });
  }
});

// regression: timed-replay-hides-the-companion
test('storybook integration: the companion keeps its words beside the clock of a replayed move', async ({
  page,
}) => {
  for (const screen of [
    [320, 568],
    [375, 553],
    [375, 600],
    [414, 714],
  ] as const) {
    await show(page, 'timed-game', screen);
    await expect(
      page.getByTestId('companion-line').getByText(/Great review/)
    ).toBeInViewport({ ratio: 0.99 });
  }
});

test('storybook integration: Word Tiles replays use the empty rack area for the full board', async ({
  page,
}) => {
  await page.setViewportSize({ width: 879, height: 720 });
  await page.goto(
    '/iframe.html?id=screens-games-word-tiles-review--review-bingo-turn&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true',
    { timeout: 15_000 }
  );
  const stage = page.locator('[data-game-board]');
  const board = page.getByTestId('game-replay-board');
  for (const height of [720, 512, 497]) {
    await page.setViewportSize({ width: 879, height });
    await expect(board).toBeInViewport({ ratio: 1 });
    await expect(board.locator('[data-cell="o15"]')).toBeInViewport({
      ratio: 1,
    });
    await expect
      .poll(async () => {
        const available = await stage.boundingBox();
        const drawn = await board.boundingBox();
        return available && drawn ? drawn.height / available.height : 0;
      })
      .toBeGreaterThan(0.85);
  }
});

for (const story of [
  'word-tiles-review--review-bingo-turn',
  'chess-review--slip',
]) {
  test(`storybook integration: ${story} keeps the score and explanation clear of move history`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await page.goto(`/iframe.html?id=screens-games-${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true',
      { timeout: 15_000 }
    );
    await page.evaluate(() => document.fonts.ready);
    const line = page.getByTestId('companion-review-line');
    const heading = line.locator('[data-speech-heading]');
    const card = line.locator('[data-speech-card]');
    const explanation = line.locator('[data-speech-room] p');
    for (const [width, height] of [
      [320, 454],
      [390, 844],
      [568, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(heading).not.toBeEmpty();
      await expect(explanation).not.toBeEmpty();
      await expect(card).toBeInViewport({ ratio: 0.99 });
      await expect(explanation).toBeInViewport({ ratio: 0.99 });
    }
  });
}

async function expectReplayArea(page: Page) {
  const board = page.locator('[data-game-board]');
  for (const area of [
    page.locator('[data-speech-card]'),
    page.locator('[data-speech-room] p'),
    page.locator('[data-player-rail]'),
    page.locator('[data-game-information]'),
    board,
    page.locator('[data-game-slot="controls"]'),
  ]) {
    await expect(area).toBeInViewport({ ratio: 0.99 });
  }
  await expect
    .poll(async () => (await board.boundingBox())?.height)
    .toBeGreaterThan(240);
}

for (const story of [
  'screens-games-word-tiles-review--review-bingo-turn',
  'screens-games-chess-review--slip',
  'screens-games-battleship-review--recorded-game',
  'screens-history-replay--timed-game',
]) {
  test(`storybook integration: ${story} keeps replay guidance, scores and controls visible across short tablet sizes`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 550, height: 497 });
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true',
      { timeout: 15_000 }
    );
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [550, 497],
      [768, 512],
      [879, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expectReplayArea(page);
      if (story === 'screens-games-battleship-review--recorded-game')
        await expect(
          page.getByRole('button', { name: 'Review shots' })
        ).toBeInViewport({ ratio: 0.99 });
    }
    await page.addInitScript(() => {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          document.documentElement.dir = 'rtl';
          document.documentElement.style.fontSize = '200%';
        },
        { once: true }
      );
    });
    await page.setViewportSize({ width: 768, height: 512 });
    await page.reload();
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true',
      { timeout: 15_000 }
    );
    await page.evaluate(() => document.fonts.ready);
    await expectReplayArea(page);
    if (story === 'screens-history-replay--timed-game') {
      const clock = page.getByTestId('game-history-move-clock');
      await expect(clock).toBeInViewport({ ratio: 0.99 });
    }
  });
}

async function openLargeReview(page: Page, story: string) {
  await page.addInitScript(() => {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        document.documentElement.style.fontSize = '200%';
      },
      { once: true }
    );
  });
  await page.setViewportSize({ width: 320, height: 454 });
  await page.goto(`/iframe.html?id=screens-games-${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

test('storybook integration: at 200% text a small phone can seek a replay and scroll to both players and the report', async ({
  page,
}) => {
  await openLargeReview(page, 'battleship-review--recorded-game');
  const board = page.locator('[data-game-board]');
  await expect(board).toBeInViewport({ ratio: 0.99 });
  expect((await board.boundingBox())?.height).toBeGreaterThan(240);
  const last = page.getByTestId('game-history-review-last');
  const back = page.getByTestId('game-history-review-back');
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await last.tap();
  await expect(back).toBeInViewport({ ratio: 0.99 });
  await back.tap();
  const selected = page.getByTestId('game-history-review-move');
  await expect(selected).toContainText('Move 32 of 33');
  await back.hover();
  await page.mouse.wheel(0, 800);
  const players = page.getByTestId('game-history-review-players');
  await expect(players).toBeInViewport({ ratio: 0.99 });
  const opponent = players.getByText('admiral_of_the_north_sea', {
    exact: true,
  });
  await expect(opponent).toBeInViewport({ ratio: 0.99 });
  expect(
    await opponent.evaluate((name) => name.scrollWidth <= name.clientWidth)
  ).toBe(true);
  const count = players.locator('[data-component="GameSeatStat"]').last();
  await expect(count).toHaveAttribute('data-value', '1');
  await expect(count).toBeInViewport({ ratio: 0.99 });
  const report = page.getByTestId('companion-review-open');
  await expect(report).toBeInViewport({ ratio: 0.99 });
  await report.tap();
  const dialog = page.getByTestId('companion-review-report');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(selected).toContainText('Move 32 of 33');
});

test('storybook integration: at 200% text Pop Out keeps both move choices above a playable rack', async ({
  page,
}) => {
  await openLargeReview(page, 'connect-four-variants--analyze-pop-out');
  const rack = page.getByTestId('companion-analysis-board');
  const drop = page.getByTestId('companion-drop');
  const pop = page.getByTestId('companion-pop');
  for (const part of [drop, pop, rack]) {
    await expect(part).toBeInViewport({ ratio: 0.99 });
  }
  const first = page.getByTestId('companion-analysis-board-column-1');
  expect((await first.boundingBox())?.width).toBeGreaterThanOrEqual(24);
  await drop.tap();
  await expect(drop).toHaveAttribute('aria-pressed', 'true');
  await pop.tap();
  await expect(rack).toHaveAttribute('data-pop-mode', 'true');
});

test('storybook integration: at 200% text a sideways phone can seek and read the report without losing the board', async ({
  page,
}) => {
  await openLargeReview(page, 'battleship-review--recorded-game');
  await page.setViewportSize({ width: 568, height: 320 });
  const board = page.locator('[data-game-board]');
  const back = page.getByTestId('game-history-review-back');
  const next = page.getByTestId('game-history-review-forward');
  const move = page.getByTestId('game-history-review-move');
  for (const target of [board, back, next]) {
    await expect(target).toBeInViewport({ ratio: 0.99 });
  }
  const before = await board.boundingBox();
  const toolbar = await page
    .locator('[data-component="SpaceBar"]')
    .boundingBox();
  if (!before || !toolbar) throw new Error('Expected the board and toolbar');
  expect(
    toolbar.y + toolbar.height <= before.y ||
      before.x + before.width <= toolbar.x
  ).toBe(true);
  await back.tap();
  await expect(move).toContainText('Move 11 of 33');
  await next.press('Enter');
  await expect(move).toContainText('Move 12 of 33');
  await back.hover();
  await page.mouse.wheel(0, 800);
  const players = page.getByTestId('game-history-review-players');
  const report = page.getByTestId('companion-review-open');
  await expect(report).toBeInViewport({ ratio: 0.99 });
  const names = players.locator('[data-chip-name]');
  await expect(names).toHaveCount(2);
  for (const name of await names.all()) {
    await expect(name).toBeInViewport({ ratio: 0.99 });
    expect(
      await name.evaluate((node) => node.clientWidth >= node.scrollWidth)
    ).toBe(true);
  }
  await expect(board).toBeInViewport({ ratio: 0.99 });
  expect(await board.boundingBox()).toEqual(before);
  await report.tap();
  await expect(page.getByTestId('companion-review-report')).toBeVisible();
});
