import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

type Shown = { readonly text: string; readonly cut: number };

const SIDEWAYS = [
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];
const SIDEWAYS_UNDER_BROWSER_BARS = [
  { width: 667, height: 331 },
  { width: 844, height: 340 },
  { width: 915, height: 332 },
  { width: 800, height: 280 },
];
const UPRIGHT = [
  { width: 320, height: 568 },
  { width: 375, height: 553 },
  { width: 390, height: 480 },
  { width: 390, height: 664 },
  { width: 600, height: 500 },
  { width: 768, height: 1024 },
];

const SHORT = [
  { width: 430, height: 480 },
  { width: 390, height: 480 },
  { width: 360, height: 480 },
];
const NARROWEST = { width: 320, height: 480 };

async function openStory(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

const openFinishedBotGame = (page: Page): Promise<void> =>
  openStory(page, 'screens-game-sessions-result--bot-opponent');

const LINE = '[data-game-slot="companion"]';
const CARDS = '[data-game-players]';
const BUTTONS = '[data-game-slot="controls"]';

function shownInRow(page: Page, row: string, parts: string): Promise<Shown[]> {
  return page.locator(`[data-bot-result] ${row}`).evaluateAll(
    (rows, wanted) =>
      rows.flatMap((each) => {
        const end = Math.min(each.getBoundingClientRect().bottom, innerHeight);
        return [...each.querySelectorAll<HTMLElement>(wanted)]
          .filter((element) => element.checkVisibility())
          .map((element) => ({
            text: element.innerText.trim(),
            cut: Math.max(
              0,
              Math.round(element.getBoundingClientRect().bottom - end)
            ),
          }));
      }),
    parts
  );
}

async function cutInHead(page: Page): Promise<string[]> {
  const line = await shownInRow(page, LINE, 'h2, p');
  const cards = await shownInRow(page, CARDS, '[data-chip-frame]');
  expect(line.length).toBeGreaterThan(0);
  return [...line, ...cards]
    .filter(({ cut }) => cut > 0)
    .map(({ text, cut }) => `${text}: ${cut}`);
}

// regression: bot-result-line-over-the-players
test('storybook integration: how a game against the computer ended is written whole above the players on phones and tablets', async ({
  page,
}) => {
  for (const size of [
    ...SIDEWAYS,
    ...SIDEWAYS_UNDER_BROWSER_BARS,
    ...UPRIGHT,
  ]) {
    await page.setViewportSize(size);
    await openFinishedBotGame(page);
    const phone = `${size.width}x${size.height}`;
    expect(await shownInRow(page, LINE, 'h2, p'), phone).toEqual([
      { text: 'You won', cut: 0 },
      { text: 'Red circle wins by four in a row.', cut: 0 },
    ]);
  }
  for (const story of [
    'screens-game-sessions-result--bot-opponent',
    'screens-games-quoridor-four--classic-lost-to-a-bot',
    'screens-games-hearts-variants--lost-to-bots',
  ]) {
    await page.setViewportSize({ width: 390, height: 664 });
    await openStory(page, story);
    for (const size of [...UPRIGHT, ...SIDEWAYS_UNDER_BROWSER_BARS]) {
      await page.setViewportSize(size);
      await expect
        .poll(() => cutInHead(page), {
          message: `${story} ${size.width}x${size.height}`,
          timeout: 2000,
        })
        .toEqual([]);
    }
  }
});

// regression: bot-result-buttons-cut-off-sideways
test('storybook integration: every button after a game against the computer is whole on a phone held sideways', async ({
  page,
}) => {
  for (const size of [...SIDEWAYS, ...SIDEWAYS_UNDER_BROWSER_BARS]) {
    await page.setViewportSize(size);
    await openFinishedBotGame(page);
    const buttons = await shownInRow(page, BUTTONS, 'button');
    for (const name of ['Play again', 'Done', 'Game settings'])
      expect(buttons.map(({ text }) => text)).toContain(name);
    expect(
      buttons.filter(({ cut }) => cut > 0),
      `${size.width}x${size.height}`
    ).toEqual([]);
  }
});

// regression: battleship-play-again-below-the-edge
test('storybook integration: after Battleship against the computer the buttons and the whole sea are on the screen of a phone', async ({
  page,
}) => {
  for (const size of [...SHORT, ...UPRIGHT]) {
    const phone = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await openStory(page, 'screens-games-battleship-board--won-against-a-bot');
    const buttons = await shownInRow(page, BUTTONS, 'button');
    expect(buttons.map(({ text }) => text)).toContain('Done');
    expect(
      buttons.filter(({ cut }) => cut > 1),
      phone
    ).toEqual([]);
    const sea = page.locator('[data-board-theme="battleship"]:visible').first();
    expect(
      await sea.evaluate((board) => {
        const room = board.closest('[data-game-board]');
        if (room === null) throw new Error('The sea lies outside the stage');
        return Math.round(
          board.getBoundingClientRect().right -
            room.getBoundingClientRect().right
        );
      }),
      phone
    ).toBeLessThanOrEqual(0);
  }
});

function wallsInCards(page: Page): Promise<Shown[]> {
  return page
    .locator('[data-game-players] [data-chip-frame]')
    .evaluateAll((cards) =>
      cards.map((card) => {
        const walls = card.querySelector('[data-component="GameSeatStat"]');
        if (walls === null) throw new Error('The card has no number of walls');
        const edge = card.getBoundingClientRect();
        const box = walls.getBoundingClientRect();
        return {
          text: walls.textContent.trim(),
          cut: Math.max(
            0,
            Math.round(box.right - edge.right),
            Math.round(box.bottom - edge.bottom)
          ),
        };
      })
    );
}

// regression: quoridor-walls-out-of-the-card-on-short-phones
test('storybook integration: a short phone shows in each card how many walls are left in Quoridor against the computer', async ({
  page,
}) => {
  const [widest, ...narrower] = SHORT;
  if (widest === undefined) throw new Error('No phone to look at');
  await page.setViewportSize(widest);
  await openStory(page, 'screens-games-quoridor-four--classic-against-a-bot');
  for (const size of [widest, ...narrower, NARROWEST]) {
    await page.setViewportSize(size);
    await expect
      .poll(() => wallsInCards(page), {
        message: `${size.width}x${size.height}`,
        timeout: 2000,
      })
      .toEqual([
        { text: 'Walls 10', cut: 0 },
        { text: 'Walls 10', cut: 0 },
      ]);
  }
});

type Words = { readonly text: string; readonly lines: number };
type Told = {
  readonly turn: string;
  readonly cut: number;
  readonly tools: readonly Words[];
};

function toldInQuoridor(page: Page): Promise<Told> {
  return page.locator('[data-game-fixed]').evaluate((stage) => {
    const written = (words: Node): DOMRect[] => {
      const range = document.createRange();
      range.selectNodeContents(words);
      return [...range.getClientRects()].filter(({ width }) => width > 1);
    };
    const line = stage.querySelector('[data-turn-pill-line="title"] > span');
    const turn = line?.lastChild;
    if (!line || !turn) throw new Error('Nobody is told whose turn it is');
    const roomEnd = Math.min(
      ...['[data-stage-status]', '[data-game-information]'].map((box) => {
        const room = line.closest(box);
        if (room === null) throw new Error(`The turn stands outside ${box}`);
        return room.getBoundingClientRect().bottom;
      })
    );
    const lowest = Math.max(...written(turn).map(({ bottom }) => bottom));
    const tools = [
      ...stage.querySelectorAll(
        ':is([data-quoridor-routes], [data-quoridor-turn]) button'
      ),
    ];
    return {
      turn: turn.textContent?.trim() ?? '',
      cut: Math.max(0, Math.round(lowest - roomEnd)),
      tools: tools
        .filter((tool) => tool.checkVisibility())
        .map((tool) => ({
          text: tool.textContent.trim(),
          lines: new Set(written(tool).map(({ top }) => Math.round(top))).size,
        })),
    };
  });
}

// regression: quoridor-turn-line-cut-on-short-phones
// regression: quoridor-routes-broken-in-two
test('storybook integration: a short phone writes the turn and the three tools of Quoridor against the computer whole', async ({
  page,
}) => {
  await page.setViewportSize({ width: 430, height: 480 });
  await openStory(page, 'screens-games-quoridor-four--classic-against-a-bot');
  for (const width of [430, 414, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 480 });
    await expect
      .poll(() => toldInQuoridor(page), {
        message: `${width}x480`,
        timeout: 2000,
      })
      .toEqual({
        turn: 'Your turn. Reach row 9.',
        cut: 0,
        tools: ['Routes', 'Move pawn', 'Place wall'].map((text) => ({
          text,
          lines: 1,
        })),
      });
  }
});
