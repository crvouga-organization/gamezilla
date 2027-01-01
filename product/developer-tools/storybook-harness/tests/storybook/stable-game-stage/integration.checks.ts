import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function open(page: Page, story: string, globals = '') {
  await page.goto(`/iframe.html?id=${story}&viewMode=story&globals=${globals}`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function rect(node: Locator) {
  const box = await node.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0)
    throw new Error(`Missing ${node.toString()}`);
  return box;
}

type Box = Awaited<ReturnType<typeof rect>>;
const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;

async function visibleBoxes(nodes: Locator) {
  const boxes = await Promise.all(
    (await nodes.all()).map((node) => node.boundingBox())
  );
  return boxes.flatMap((box) => (box && box.height > 0 ? [box] : []));
}

async function expectFullWidth(page: Page, drawing: Locator) {
  const viewport = page.viewportSize();
  if (!viewport || viewport.width > 879 || viewport.width >= viewport.height)
    return;
  const box = await rect(drawing);
  expect(box.x).toBeCloseTo(0, 0);
  expect(box.width).toBeCloseTo(viewport.width, 0);
}

async function expectFittedDrawing(surface: Locator, board: Box) {
  const drawing = await rect(surface.locator('[data-game-board-content]'));
  const spareWidth = board.width - drawing.width;
  const spareHeight = board.height - drawing.height;
  expect(drawing.x).toBeCloseTo(board.x + spareWidth / 2, 0);
  expect(drawing.y).toBeGreaterThanOrEqual(board.y - 1);
  expect(bottom(drawing)).toBeLessThanOrEqual(bottom(board) + 1);
  expect(spareWidth).toBeGreaterThanOrEqual(-1);
  expect(Math.min(spareWidth, spareHeight)).toBeLessThanOrEqual(1);
}

async function showLessonHint(page: Page) {
  const hint = page.getByTestId('practice-hint');
  if (!(await hint.isVisible()))
    await page.getByRole('button', { name: 'More', exact: true }).click();
  await hint.click();
}

async function dialogueLayout(page: Page) {
  const stage = page.locator('[data-game-fixed]');
  return {
    companion: await rect(stage.locator('[data-game-slot="companion"]')),
    bubble: await rect(stage.locator('[data-component="SpeechBubble"]')),
    words: await rect(stage.locator('[data-speech-room]')),
    board: await rect(stage.locator('[data-game-board-content]')),
    actions: await rect(stage.locator('[data-game-slot="controls"]')),
  };
}

async function checkExpansion(
  page: Page,
  before: Awaited<ReturnType<typeof dialogueLayout>>
) {
  const expand = page.getByRole('button', {
    name: 'Show the whole message',
  });
  if (page.viewportSize()?.width === 390) await expect(expand).toBeVisible();
  if (await expand.isVisible()) {
    await expand.click();
    await expect(
      page.getByRole('button', { name: 'Show less of the message' })
    ).toBeVisible();
    expect(await dialogueLayout(page)).toEqual(before);
  }
}

async function frame(page: Page) {
  const surface = page.locator('[data-game-board]');
  const board = await rect(surface);
  await expect
    .poll(async () =>
      surface.evaluate((element) => [
        element.scrollWidth - element.clientWidth,
        element.scrollHeight - element.clientHeight,
      ])
    )
    .toEqual([0, 0]);
  await expectFullWidth(page, surface);
  await expectFittedDrawing(surface, board);
  const host = await rect(page.locator('[data-game-column]'));
  const actions = await rect(page.locator('[data-game-slot="controls"]'));
  const besideBoard = (box: Box) => box.x >= right(board) - 1;
  const aboveBoard = (box: Box) => bottom(box) <= board.y + 1;
  const aboveActions = (box: Box) =>
    besideBoard(actions) || bottom(box) <= actions.y + 1;
  expect(aboveActions(board)).toBe(true);
  expect(bottom(actions)).toBeLessThanOrEqual(
    await page.evaluate(() => innerHeight + 1)
  );
  const information = await visibleBoxes(
    page.locator(
      '[data-component="GameStageStatus"], [data-game-slot="history"]'
    )
  );
  const railed = besideBoard(actions) || information.some(besideBoard);
  expect(right(actions)).toBeLessThanOrEqual(right(host) + 1);
  if (!railed) {
    expect(board.width).toBeCloseTo(host.width, 0);
    expect(board.x).toBeCloseTo(host.x, 0);
  }
  for (const box of information)
    expect(besideBoard(box) || aboveBoard(box), JSON.stringify(box)).toBe(true);
  for (const box of await visibleBoxes(page.locator('[data-game-players] > *')))
    expect(
      besideBoard(box) ||
        aboveBoard(box) ||
        (box.y >= bottom(board) - 1 && aboveActions(box)),
      JSON.stringify(box)
    ).toBe(true);
  return { board, actions };
}

type StageGeometry = Awaited<ReturnType<typeof frame>> & {
  grid: Box;
  history: Box;
  status: Box;
  space: Box;
};

// regression: quoridor-history-pushes-board
test('stable game stage keeps the reported Quoridor positions on phone and tablet', async ({
  page,
}, info) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1153, height: 2000 },
  ]) {
    await page.setViewportSize(viewport);
    let previous: StageGeometry | undefined;
    for (const [story, moves] of [
      ['both-pawns-advanced', 4],
      ['pawns-passed', 8],
    ] as const) {
      await open(page, `screens-games-quoridor-classic--${story}`);
      const history = page.getByTestId('board-moves');
      await history.click();
      await expect(
        page.getByTestId(`game-session-review-move-${moves}`)
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Review moves', exact: true })
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(history).toHaveAttribute('aria-expanded', 'false');
      const boxes = await frame(page);
      const grid = await rect(page.getByTestId('game-session-board'));
      expect(grid.x + grid.width / 2).toBeCloseTo(
        boxes.board.x + boxes.board.width / 2,
        0
      );
      expect(grid.width).toBeGreaterThan(boxes.board.width * 0.9);
      const cell = await rect(
        page.getByTestId('game-session-board').locator('[data-cell]').first()
      );
      expect(cell.height).toBeCloseTo(cell.width, 0);
      const geometry = {
        ...boxes,
        grid,
        history: await rect(history),
        status: await rect(page.locator('[data-component="GameStageStatus"]')),
        space: await rect(page.locator('[data-space-row="actions"]')),
      };
      if (previous) expect(geometry).toEqual(previous);
      previous = geometry;
      const name = `quoridor-${viewport.width}x${viewport.height}-move-${moves}.png`;
      const path = info.outputPath(name);
      await page.screenshot({ path });
      await info.attach(name, { path, contentType: 'image/png' });
    }
  }
});

test('phone layouts fit all players above the board and bot difficulty above Start', async ({
  page,
}) => {
  for (const viewport of [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await open(page, 'screens-games-quoridor-hill--four-player-round');
    const players = page.locator('[data-game-players]');
    const seats = players.locator('[data-component="GamePlayerChip"]');
    await expect(seats).toHaveCount(4);
    const turn = await rect(page.locator('[data-game-information]'));
    for (const seat of await seats.all()) {
      await expect(seat).toBeInViewport({ ratio: 1 });
      const box = await rect(seat);
      expect(box.y + box.height).toBeLessThanOrEqual(turn.y + 1);
    }

    await open(page, 'screens-game-sessions-home--play-bot');
    const difficulty = page.getByTestId('play-bots-difficulty');
    await expect(difficulty).toBeInViewport({ ratio: 1 });
    const options = await rect(difficulty);
    const start = await rect(page.getByTestId('game-session-start'));
    expect(options.y + options.height).toBeLessThanOrEqual(start.y + 1);
    await expect(page.getByTestId('game-session-start')).toBeInViewport({
      ratio: 1,
    });
  }
});

// regression: quoridor-hill-desktop-board-below-target-size
test('stable game stage centres playable Quoridor squares in a height-limited desktop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'screens-games-quoridor-hill--four-player-round');
  const { board } = await frame(page);
  const grid = await rect(page.getByTestId('game-session-board'));
  expect(grid.x + grid.width / 2).toBeCloseTo(board.x + board.width / 2, 0);
  expect(
    (
      await rect(
        page.getByTestId('game-session-board').locator('[data-cell]').first()
      )
    ).width
  ).toBeGreaterThanOrEqual(44);
});

const consumers = [
  'screens-games-chess-board--your-turn',
  'screens-games-connect-four-board--your-turn',
  'screens-games-quoridor-classic--both-pawns-advanced',
  'screens-games-quoridor-hill--waiting-for-others',
  'screens-games-word-tiles-board--two-player-match',
  'screens-games-battleship-board--opening',
  'screens-games-hearts-board--waiting-for-turn',
  'screens-games-pong-stage--rally',
  'screens-games-light-cycles-stage--riding',
  'screens-game-sessions-stage--long-record',
  'screens-game-sessions-stage--four-seats',
  'screens-game-sessions-stage--review-moves',
  'screens-game-sessions-result--you-win',
  'screens-matchmaking-private-setup--choosing',
  'screens-matchmaking-private-setup--waiting',
  'screens-matchmaking-stage--matched',
  'screens-matchmaking-result--after-the-game',
  'screens-history-replay--long-game',
];

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
]) {
  test.describe(`stable game stage at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    for (const story of consumers) {
      test(story, async ({ page }, info) => {
        await open(page, story);
        await frame(page);
        if (story.includes('chess-board') || story.includes('quoridor-'))
          await expectFullWidth(page, page.getByTestId('game-session-board'));
        if (!story.includes('history-replay'))
          await expect(
            page.locator(
              '[data-game-slot="companion"], [data-component="CompanionLine"]'
            )
          ).toHaveCount(0);
        if (viewport.width === 390) {
          const path = info.outputPath(story + '.png');
          await page.screenshot({ path });
          await info.attach(story, { path, contentType: 'image/png' });
        }
      });
    }
    test('parameterized space game', async ({ page }) => {
      await open(page, 'space-in-game--screen');
      const bar = await rect(page.locator('[data-space-row="actions"]'));
      const players = await rect(
        page.locator('[data-component="SpacePeopleRow"]')
      );
      const status = await rect(
        page
          .locator('[data-space-board]')
          .locator('xpath=preceding-sibling::*[1]')
      );
      const board = await rect(page.locator('[data-space-board]'));
      const actions = await rect(
        page.getByRole('group', { name: 'Game actions' })
      );
      expect(players.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
      expect(status.y).toBeGreaterThanOrEqual(players.y + players.height - 1);
      if (viewport.height <= 440) {
        for (const row of [players, status, actions])
          expect(row.x).toBeGreaterThanOrEqual(right(board) - 1);
        expect(board.y).toBeGreaterThanOrEqual(bottom(bar) - 1);
        expect(bottom(board)).toBeLessThanOrEqual(viewport.height + 1);
      } else {
        expect(board.y).toBeGreaterThanOrEqual(bottom(status) - 1);
        expect(actions.y).toBeGreaterThanOrEqual(bottom(board) - 1);
      }
      expect(board.x).toBeGreaterThanOrEqual(-1);
      expect(board.x + board.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(bottom(actions)).toBeLessThanOrEqual(viewport.height + 1);
    });
  });
}

async function expectWholePosition(well: Locator, drawing: Locator) {
  await expect(drawing).toBeInViewport({ ratio: 0.998 });
  const area = await rect(well);
  const board = await rect(drawing);
  const aspect = await drawing.evaluate((element) =>
    element instanceof SVGSVGElement
      ? element.viewBox.baseVal.width / element.viewBox.baseVal.height
      : 1
  );
  expect(board.height).toBeGreaterThan(100);
  expect(Math.abs(board.width - board.height * aspect)).toBeLessThan(1);
  expect(board.x).toBeGreaterThanOrEqual(area.x - 1);
  expect(board.y).toBeGreaterThanOrEqual(area.y - 1);
  expect(right(board)).toBeLessThanOrEqual(right(area) + 1);
  expect(bottom(board)).toBeLessThanOrEqual(bottom(area) + 1);
}

test('storybook integration: a mirror can scroll between fleets without enabling play', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(
    page,
    'space-in-game--screen',
    'spaceGame:battleship;spaceViewpoint:guestMirror'
  );
  const well = page.locator('[data-space-board]');
  const fleet = page.getByTestId('space-battleship-own');
  await expect(fleet).not.toBeInViewport();
  await well.hover();
  await page.mouse.wheel(0, 600);
  await expect(fleet).toBeInViewport({ ratio: 0.998 });
  await well.press('Home');
  await expect(fleet).not.toBeInViewport();
  await expect(well.locator('button:enabled')).toHaveCount(0);
  await expect(
    page.getByText('Another device is in control.')
  ).toBeInViewport();
});

// The parameterized template and live game screens have different stage owners.
for (const [game, session, drawing] of [
  [
    'chess',
    'screens-games-chess-board--your-turn',
    '[data-component="ChessBoard"]',
  ],
  [
    'light-cycles',
    'screens-games-light-cycles-stage--riding',
    '[data-component="TrailArena"] > svg[data-testid$="-drawing"]',
  ],
] as const) {
  for (const story of ['space-in-game--screen', session]) {
    for (const view of ['hostMirror', 'guestMirror', 'guestHostOffline']) {
      test(`storybook integration: ${game} keeps the full position and status on ${story} as ${view}`, async ({
        page,
      }) => {
        await open(page, story, `spaceGame:${game};spaceViewpoint:${view}`);
        const example = story === 'space-in-game--screen';
        const well = page.locator(
          example ? '[data-space-board]' : '[data-game-board]'
        );
        const status = example
          ? page
              .getByRole('group', { name: 'Game actions' })
              .getByRole('status')
          : page.getByTestId(
              view === 'guestHostOffline'
                ? 'space-host-offline'
                : 'space-device-control-status'
            );
        for (const [width, height] of [
          [1440, 844],
          [320, 568],
          [390, 844],
          [568, 320],
          [844, 390],
        ] as const) {
          await page.setViewportSize({ width, height });
          await expect(status).toBeInViewport({ ratio: 1 });
          await expectWholePosition(well, well.locator(drawing));
        }
      });
    }
  }
}

test('storybook integration: puzzle status takes keyboard focus only when it overflows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'screens-puzzle-challenges--survival-retry');
  const info = page.locator('[data-component="PuzzleInfo"]');
  await expect(info).not.toHaveAttribute('tabindex', '0');
  await info
    .locator(':scope > *')
    .first()
    .evaluate((status) => {
      status.style.minInlineSize = '20rem';
    });
  await expect
    .poll(() => info.evaluate((node) => node.scrollWidth - node.clientWidth))
    .toBeGreaterThan(0);
  await expect(info).toHaveAttribute('tabindex', '0');
  await info.focus();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => info.evaluate((node) => node.scrollLeft))
    .toBeGreaterThan(0);
  await page.keyboard.press('Tab');
  await expect(info).not.toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(info).toBeVisible();
  await expect
    .poll(() => info.evaluate((node) => node.scrollWidth - node.clientWidth))
    .toBe(0);
  await expect(info).not.toHaveAttribute('tabindex', '0');
});

test.describe('game menu and puzzle stage evidence', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const [story, selector] of [
    ['screens-game-home--with-puzzles-and-settings', '[data-layout="hero"]'],
    [
      'screens-puzzle-feed-in-a-space--host-setup',
      '[data-testid="puzzle-feed-start"]',
    ],
    [
      'screens-puzzle-feed-in-a-space--daily-puzzle',
      '[data-testid="puzzle-feed-daily"]',
    ],
    [
      'screens-puzzle-challenges--first-sprint',
      '[data-testid="puzzle-challenge-rules"]',
    ],
    [
      'screens-puzzle-challenges--first-survival',
      '[data-testid="puzzle-challenge-rules"]',
    ],
    [
      'screens-puzzle-packs-pack-practice--daily-not-started',
      '[data-testid="puzzle-pack-daily-play"]',
    ],
    ['screens-matchmaking-home--choose-time-control', '[aria-pressed="true"]'],
    [
      'screens-matchmaking-searching--searching',
      '[data-testid="multiplayer-screen"]',
    ],
    ['screens-puzzle-feed-stage--solving', '[data-component="PuzzleBoard"]'],
    ['screens-games-sokoban-puzzle--in-progress', '[data-testid]'],
    ['screens-games-numberlink-puzzle--in-progress', '[data-testid]'],
  ] as const) {
    test(story, async ({ page }, info) => {
      await open(page, story);
      await expect(page.locator(selector).first()).toBeVisible();
      const path = info.outputPath(story + '.png');
      await page.screenshot({ path });
      await info.attach(story, { path, contentType: 'image/png' });
    });
  }
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1440, 900],
] as const) {
  test.describe(`shared board geometry ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });
    test('the puzzle result keeps the exact solving board', async ({
      page,
    }) => {
      await open(page, 'screens-puzzle-feed-stage--solving');
      const drawing = page.locator('[data-component="PuzzleBoard"]');
      const box = await rect(drawing);
      const before = await dialogueLayout(page);
      await verifyPlayArea(page);
      for (const story of [
        'screens-puzzle-feed-stage--companion-thinking',
        'screens-puzzle-feed-stage--long-companion-line',
        'screens-puzzle-feed-result--solved',
      ]) {
        await open(page, story);
        await expectFullWidth(page, drawing);
        await verifyPlayArea(page);
        expect(await rect(drawing)).toEqual(box);
        expect(await dialogueLayout(page)).toEqual(before);
        if (story.endsWith('long-companion-line')) {
          await checkExpansion(page, before);
        }
      }
    });
    test('bot dialogue keeps the board and message in place', async ({
      page,
    }) => {
      await open(page, 'screens-game-sessions-stage--bot-game-your-turn');
      const before = await dialogueLayout(page);
      await open(page, 'screens-game-sessions-stage--bot-thinking');
      expect(await dialogueLayout(page)).toEqual(before);
      await expectFullWidth(page, page.getByTestId('game-session-board'));
    });
    test('a hint cannot resize or hide a lesson board', async ({ page }) => {
      await open(page, 'screens-game-home-how-to-play--skill-check');
      const drawing = page.locator('[data-game-surface]').first();
      const before = await rect(drawing);
      await verifyPlayArea(page);
      await expectFullWidth(page, drawing);
      const layout = await dialogueLayout(page);
      await showLessonHint(page);
      expect(await dialogueLayout(page)).toEqual(layout);
      await verifyPlayArea(page);
      expect(await rect(drawing)).toEqual(before);
    });
    test('switching movers keeps the position in place', async ({ page }) => {
      await open(page, 'screens-games-sokoban-relay--together');
      const drawing = page.getByTestId('relay-board');
      const before = await rect(drawing);
      await verifyPlayArea(page);
      await expectFullWidth(page, drawing);
      await page.getByTestId('room-puzzle-seat').click();
      await expect(page.getByText('You · Mover 2')).toBeVisible();
      expect(await rect(drawing)).toEqual(before);
      await verifyPlayArea(page);
    });
  });
}
async function verifyPlayArea(page: Page) {
  const stage = page.locator('[data-game-fixed]');
  const board = await rect(stage.locator('[data-game-board]'));
  const controls = await rect(stage.locator('[data-game-slot="controls"]'));
  const companion = await rect(stage.locator('[data-game-slot="companion"]'));
  const screen = await rect(page.locator('[data-game-column]'));
  const beside = controls.x >= board.x + board.width - 1;
  expect(beside || controls.y >= board.y + board.height - 1).toBe(true);
  expect(
    beside
      ? companion.x >= board.x + board.width - 1
      : companion.y + companion.height <= board.y + 1
  ).toBe(true);
  expect(controls.y + controls.height).toBeLessThanOrEqual(
    screen.y + screen.height + 1
  );
  expect(
    await stage.evaluate((element) => {
      const well = element.querySelector('[data-game-board]');
      if (!well) throw new Error('Missing board');
      return [
        document.documentElement.scrollHeight - innerHeight,
        element.scrollHeight - element.clientHeight,
        well.scrollHeight - well.clientHeight,
      ];
    })
  ).toEqual([0, 0, 0]);
}

test('shared board geometry keeps coordinate tools below a full width board', async ({
  page,
}) => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
  ]) {
    await page.setViewportSize(viewport);
    await open(page, 'screens-games-quoridor-hill--opening');
    const drawing = page.getByTestId('game-session-board');
    const board = await rect(drawing);
    await expectFullWidth(page, drawing);
    await page.getByRole('button', { name: 'Coordinates' }).press('Enter');
    const picker = page.getByTestId('game-session-board-precise-target');
    await expect(picker).toBeVisible();
    expect(await rect(drawing)).toEqual(board);
    const tool = await rect(picker);
    expect(tool.y).toBeGreaterThanOrEqual(board.y + board.height);
    expect(tool.y + tool.height).toBeLessThanOrEqual(viewport.height);
    await page.getByRole('button', { name: 'Done' }).click();
    expect(await rect(drawing)).toEqual(board);
  }
});

test('a second client takes the free mover without disturbing the first', async ({
  page,
}) => {
  await open(page, 'screens-games-sokoban-relay--two-clients');
  await expect(page.getByText('You · Mover 1 · Partner joined')).toBeVisible();
  await expect(page.getByText('You · Mover 2 · Partner joined')).toBeVisible();
  await expect(page.getByTestId('room-puzzle-seat')).toHaveCount(0);
  await expect(page.locator('[data-game-slot="companion"]')).toHaveCount(0);
});
