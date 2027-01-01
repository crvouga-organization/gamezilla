import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import {
  coveredCells,
  coveredSeatFacts,
  cutStatusParts,
  movedParts,
  type Place,
  placesOf,
  seatLabelFaults,
  singleLineLabel,
  spilledStats,
  splitWords,
} from './readings';

test.use({ hasTouch: true });

type Screen = readonly [width: number, height: number];

const RESULT = 'screens-game-sessions-result--';
const STAGE = 'screens-game-sessions-stage--';
const HEARTS = 'screens-games-hearts-board--';

async function show(page: Page, story: string, [width, height]: Screen) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error('Expected an element with a box');
  return box;
}

async function expectWholeWords(page: Page, story: string, screen: Screen) {
  await show(page, story, screen);
  const labels = page.locator('[data-command-part] [data-button-label]');
  await expect(labels.first()).toBeAttached();
  expect(
    await labels.evaluateAll(splitWords),
    `${story} at ${screen.join('x')}`
  ).toEqual([]);
}

async function expectCommandsOnScreen(page: Page, [, height]: Screen) {
  const commands = page.locator(
    ':is([data-command-part], [data-board-input]) button:visible'
  );
  await expect(commands.first()).toBeVisible();
  for (const command of await commands.all()) {
    const box = await boxOf(command);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  }
}

async function expectFullSize(
  page: Page,
  story: string,
  screens: readonly Screen[]
) {
  for (const [at, [width, height]] of screens.entries()) {
    if (at === 0) await show(page, story, [width, height]);
    else await page.setViewportSize({ width, height });
    await page.locator('[data-table-felt]').scrollIntoViewIfNeeded();
    await expect(
      page.locator('[data-game-board-content]'),
      `${story} at ${width}x${height}`
    ).toHaveCSS('zoom', '1');
  }
}

async function squareHeight(page: Page, story: string, screen: Screen) {
  await show(page, story, screen);
  const cells = page.locator('[data-quoridor-surface] [data-cell]');
  await expect(cells).toHaveCount(81);
  const [first, last] = [await boxOf(cells.first()), await boxOf(cells.last())];
  return Math.abs(first.y - last.y) / 8;
}

// regression: command-words-split-on-short-phones
test('storybook integration: commands keep every word whole on short phones', async ({
  page,
}) => {
  const again = `${RESULT}play-again`;
  const lesson = 'screens-game-home-how-to-play--lesson-complete';
  await expectWholeWords(page, `${RESULT}open-moves`, [390, 480]);
  for (const story of [again, lesson]) {
    await expectWholeWords(page, story, [390, 480]);
    await expectWholeWords(page, story, [320, 454]);
  }
});

// regression: standings-command-splits-its-word
test('storybook integration: the Standings command keeps its word whole on a 320px phone', async ({
  page,
}) => {
  await expectWholeWords(page, `${RESULT}tournament-game`, [320, 568]);
});

// regression: status-line-cut-off-on-phones
test('storybook integration: the line under the players shows whole letters and pieces on phones', async ({
  page,
}) => {
  for (const [story, screen] of [
    ['opponents-turn', [390, 480]],
    ['opponent-just-left', [390, 664]],
    ['review-moves', [414, 714]],
  ] as const) {
    await show(page, `${STAGE}${story}`, screen);
    const status = page.locator('[data-stage-status]');
    await expect(status).toBeVisible();
    expect(await status.evaluate(cutStatusParts), story).toEqual([]);
  }
});

// regression: move-review-hides-which-move-is-shown
test('storybook integration: a move review beside a companion says which move is shown', async ({
  page,
}) => {
  await show(page, `${RESULT}open-moves`, [390, 480]);
  const line = page.getByTestId('game-session-reviewing');
  await expect(line).toBeInViewport({ ratio: 0.9 });
  await page.setViewportSize({ width: 320, height: 454 });
  await expect(line).toBeInViewport({ ratio: 0.9 });
});

// regression: rematch-answer-hangs-off-phone
test('storybook integration: the answer to a four-player rematch stays on the screen', async ({
  page,
}) => {
  for (const screen of [
    [320, 568],
    [390, 480],
    [390, 844],
  ] as const) {
    await show(page, `${RESULT}four-player-rematch-to-answer`, screen);
    const answer = await boxOf(
      page.locator('[data-command-part] [data-companion-target="accept"]')
    );
    expect(answer.y + answer.height).toBeLessThanOrEqual(screen[1]);
  }
});

// regression: fleet-builder-hides-its-last-row
test('storybook integration: the fleet builder shows all ten rows on short phones', async ({
  page,
}) => {
  for (const screen of [
    [390, 480],
    [375, 553],
  ] as const) {
    await show(page, 'screens-games-battleship-setup--complete', screen);
    const cells = page.locator(
      '[data-component="BattleshipNavigableGrid"] [data-cell]'
    );
    await expect(cells).toHaveCount(100);
    expect(await cells.evaluateAll(coveredCells)).toEqual([]);
  }
});

test('storybook integration: Battleship keeps the last row clear of Ready throughout setup', async ({
  page,
}) => {
  for (const [story, complete] of [
    ['setup-screen-fleet-incomplete', false],
    ['on-the-setup-screen', true],
  ] as const) {
    await show(page, `screens-games-battleship-setup--${story}`, [320, 454]);
    const cells = page.locator(
      '[data-component="BattleshipNavigableGrid"] [data-cell]'
    );
    await expect(cells).toHaveCount(100);
    expect(await cells.evaluateAll(coveredCells)).toEqual([]);
    const corner = page.getByTestId('game-session-setup-cell-j10');
    await expect(corner).toBeInViewport({ ratio: 1 });
    expect((await boxOf(corner)).height).toBeGreaterThanOrEqual(24);
    const ready = page.getByTestId('game-session-setup-choose');
    await expect(ready).toBeEnabled({ enabled: complete });
    await expect(ready).toBeInViewport({ ratio: 1 });
    expect((await boxOf(ready)).height).toBeGreaterThanOrEqual(44);
  }
});

// regression: hearts-table-shrinks-on-phones
test('storybook integration: Hearts keeps full touch targets on phones while passing', async ({
  page,
}) => {
  for (const screen of [
    [390, 480],
    [390, 664],
    [414, 714],
    [599, 360],
    [640, 360],
    [667, 331],
    [740, 360],
  ] as const) {
    await show(page, `${HEARTS}pass-three-cards`, screen);
    const targets = page.locator(
      '[data-testid="game-session-board-hand"] button, [data-testid="game-session-board-pass"]'
    );
    await expect(targets).toHaveCount(14);
    for (const target of await targets.all()) {
      const box = await boxOf(target);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.y + box.height).toBeLessThanOrEqual(screen[1]);
    }
  }
});

// regression: hearts-cards-against-bots-too-small
test('storybook integration: Hearts against bots shows the companion and cards a finger can hit on phones', async ({
  page,
}) => {
  for (const story of ['companion-while-passing', 'companion-while-playing'])
    for (const [screen, width, height] of [
      [[320, 454], 38, 32],
      [[390, 480], 42, 35],
      [[375, 553], 44, 44],
      [[390, 664], 44, 44],
      [[414, 714], 44, 44],
    ] as const) {
      await show(page, `screens-games-hearts-variants--${story}`, screen);
      const words = page.locator('[data-component="SpeechBubble"]');
      await expect(words).toBeInViewport({ ratio: 0.95 });
      const cards = page.locator(
        '[data-testid="game-session-board-hand"] button'
      );
      await expect(cards).toHaveCount(13);
      for (const card of await cards.all()) {
        await expect(card).toBeInViewport({ ratio: 0.99 });
        const box = await boxOf(card);
        expect(box.width).toBeGreaterThanOrEqual(width);
        expect(box.height).toBeGreaterThanOrEqual(height);
      }
    }
});

// regression: hearts-table-jumps-when-play-begins
test('storybook integration: the Hearts table and hand stay where they are when play begins', async ({
  page,
}) => {
  const screens = [
    [320, 454],
    [320, 568],
    [375, 553],
    [390, 480],
    [390, 664],
    [390, 757],
    [768, 1024],
    [844, 390],
    [1280, 720],
  ] as const;
  const stages = [
    'companion-after-passing',
    'companion-before-first-card',
    'companion-without-clubs',
  ];
  const places: Place[][] = [];
  for (const stage of stages) {
    await show(page, `screens-games-hearts-variants--${stage}`, screens[0]);
    const parts = page.locator(
      '[data-table-felt], [data-testid="game-session-board-hand"], [data-table-felt] [data-component="GameTableSeat"]'
    );
    await expect(parts).toHaveCount(6);
    const found: Place[] = [];
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height });
      found.push(...(await parts.evaluateAll(placesOf, `${width}x${height}`)));
    }
    places.push(found);
  }
  const [waiting = [], ...playing] = places;
  for (const [index, stage] of playing.entries())
    expect(movedParts(waiting, stage), stages[index + 1]).toEqual([]);
});

// regression: hearts-frame-changes-when-its-table-appears
test('storybook integration: nothing around the Hearts table moves when the table appears', async ({
  page,
}) => {
  for (const screen of [
    [320, 454],
    [320, 568],
    [390, 480],
    [390, 664],
    [390, 757],
  ] as const) {
    await show(page, `${HEARTS}pass-three-cards`, screen);
    const line = page.locator('[data-stage-status]');
    const board = page.locator('[data-game-board]');
    const drawn = [await boxOf(line), await boxOf(board)];
    await page
      .locator('[data-hearts-table]')
      .evaluate((table) => table.remove());
    expect([await boxOf(line), await boxOf(board)], screen.join('x')).toEqual(
      drawn
    );
  }
});

// regression: hearts-hand-jumps-on-the-third-card
test('storybook integration: choosing cards to pass leaves the Hearts hand and button in place', async ({
  page,
}) => {
  for (const story of [
    `${HEARTS}passing`,
    'screens-games-hearts-variants--companion-while-passing',
  ])
    for (const screen of [
      [320, 568],
      [360, 640],
      [360, 800],
      [390, 664],
      [390, 844],
    ] as const) {
      await show(page, story, screen);
      const hand = page.getByTestId('game-session-board-hand');
      const pass = page.getByTestId('game-session-board-pass');
      const cards = hand.getByRole('button');
      await expect(cards).toHaveCount(13);
      const before = [await boxOf(hand), await boxOf(pass)];
      for (const chosen of [1, 2, 3]) {
        await cards.nth(chosen - 1).click();
        await expect(page.getByText(`${chosen} of 3 chosen`)).toBeVisible();
        expect(
          [await boxOf(hand), await boxOf(pass)],
          `${story} at ${screen.join('x')}, ${chosen} chosen`
        ).toEqual(before);
      }
    }
});

// regression: hearts-table-shrunk-on-tall-phones
test('storybook integration: tall phones show the Hearts table at its full size', async ({
  page,
}) => {
  for (const story of [
    'screens-games-hearts-variants--companion-while-passing',
    'screens-games-hearts-variants--companion-while-playing',
    'screens-games-hearts-variants--guaranteed-claim',
    `${HEARTS}pass-three-cards`,
  ])
    await expectFullSize(page, story, [
      [390, 844],
      [360, 800],
      [375, 812],
      [390, 781],
      [412, 915],
      [430, 932],
    ]);
  for (const [screen, height] of [
    [[390, 757], 52],
    [[384, 832], 44],
    [[390, 844], 44],
    [[393, 852], 44],
  ] as const) {
    await show(page, 'screens-games-hearts-variants--guaranteed-claim', screen);
    const claim = page.getByTestId('game-session-board-claim');
    await expect(claim).toHaveAccessibleName('Claim 2 tricks');
    expect((await boxOf(claim)).height).toBe(height);
    expect(await claim.evaluate(singleLineLabel), screen.join('x')).toBe(true);
  }
});

// regression: hearts-matched-table-shrunk-on-phones
test('storybook integration: a matched Hearts table is at its full size on phones', async ({
  page,
}) => {
  await expectFullSize(page, 'screens-games-hearts-variants--matched-deal', [
    [390, 844],
    [320, 640],
    [360, 640],
    [375, 667],
    [390, 737],
    [360, 800],
    [412, 915],
  ]);
  const seats = page.locator('section[data-player="false"]');
  await expect(seats).toHaveCount(4);
  for (const seat of await seats.all())
    await expect(seat).toHaveText(/13 cards.*Score 0.*This deal \+0/);
});

// regression: hearts-trick-points-cover-deal-points
test('storybook integration: the points of a Hearts trick never cover the points of the deal', async ({
  page,
}) => {
  for (const story of [`${HEARTS}trick-taken`, `${HEARTS}queen-taken`])
    for (const screen of [
      [320, 568],
      [375, 553],
      [390, 664],
    ] as const) {
      await show(page, story, screen);
      const seats = page.locator('[data-table-felt] section[data-position]');
      await expect(seats).toHaveCount(4);
      expect(await seats.evaluateAll(coveredSeatFacts)).toEqual([]);
    }
});

// regression: hearts-chosen-label-invisible-in-narrow-seats
test('storybook integration: every Hearts player who has passed is marked on phones', async ({
  page,
}) => {
  for (const screen of [
    [320, 568],
    [390, 480],
    [390, 664],
    [390, 844],
  ] as const) {
    await show(page, `${HEARTS}passed-waiting-for-others`, screen);
    const seats = page.locator(
      '[data-table-felt] section:has([data-seat-event])'
    );
    await expect(seats).toHaveCount(3);
    expect(await seats.evaluateAll(seatLabelFaults)).toEqual([]);
  }
});

// regression: hearts-spectator-table-half-empty
test('storybook integration: people watching Hearts sideways see the table across the whole room', async ({
  page,
}) => {
  await show(page, `${HEARTS}watching`, [844, 390]);
  const room = await boxOf(page.locator('[data-hearts-table]'));
  const felt = await boxOf(page.locator('[data-table-felt]'));
  expect(felt.width).toBeGreaterThan(0.9 * room.width);
});

// regression: quoridor-squares-shrink-on-taller-phones
test('storybook integration: Quoridor squares never shrink when the phone gets taller', async ({
  page,
}) => {
  for (const story of [
    'screens-games-quoridor-classic--choose-wall-then-place',
    'screens-games-quoridor-hill--recover-wall-placement',
  ]) {
    let shorter = 0;
    for (const height of [480, 500, 553, 570, 635, 664]) {
      const square = await squareHeight(page, story, [375, height]);
      expect(square, `${story} at 375x${height}`).toBeGreaterThan(shorter - 1);
      await expectCommandsOnScreen(page, [375, height]);
      shorter = square;
    }
  }
});

// regression: quoridor-wall-count-under-next-player
test('storybook integration: both Quoridor players keep their wall count beside their name', async ({
  page,
}) => {
  for (const screen of [
    [320, 568],
    [390, 480],
    [375, 553],
  ] as const) {
    await show(
      page,
      'screens-games-quoridor-classic--choose-wall-then-place',
      screen
    );
    const chips = page.locator('[data-component="GamePlayerChip"]');
    await expect(chips).toHaveCount(2);
    expect(await chips.evaluateAll(spilledStats)).toEqual([]);
  }
});

// regression: next-defense-cut-off-on-narrow-phones
test('storybook integration: the practice dialog shows both of its buttons whole on a 320px phone', async ({
  page,
}) => {
  await show(page, 'screens-game-home-lessons--defense-series', [320, 568]);
  for (const target of ['series-previous', 'series-next']) {
    const button = page.getByTestId(target);
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 0.99 });
  }
});

// regression: chess-study-notes-cut-off-beside-board
test('storybook integration: the chess study says whose turn it is in a short window', async ({
  page,
}) => {
  await show(
    page,
    'screens-games-chess-study--computer-game-moves',
    [915, 560]
  );
  const panel = page.locator('[data-game-slot="companion"]');
  for (const words of ['You play White', '1... e5 · Your move'])
    await expect(panel.getByText(words)).toBeInViewport({ ratio: 0.9 });
});
