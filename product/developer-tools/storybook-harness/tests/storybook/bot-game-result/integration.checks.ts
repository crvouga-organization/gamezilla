import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

type Shown = { readonly text: string; readonly cut: number };

const SIDEWAYS = [
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];
const UPRIGHT = [
  { width: 320, height: 568 },
  { width: 390, height: 480 },
  { width: 390, height: 664 },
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

function shownInRow(page: Page, slot: string, parts: string): Promise<Shown[]> {
  return page
    .locator(`[data-bot-result] > [data-game-slot="${slot}"]`)
    .evaluate((row, wanted) => {
      const end = Math.min(row.getBoundingClientRect().bottom, innerHeight);
      return [...row.querySelectorAll<HTMLElement>(wanted)]
        .filter((element) => element.checkVisibility())
        .map((element) => ({
          text: element.innerText.trim(),
          cut: Math.max(
            0,
            Math.round(element.getBoundingClientRect().bottom - end)
          ),
        }));
    }, parts);
}

// regression: bot-result-line-over-the-players
test('storybook integration: how a game against the computer ended is written whole above the players on phones and tablets', async ({
  page,
}) => {
  for (const size of [...SIDEWAYS, ...UPRIGHT]) {
    await page.setViewportSize(size);
    await openFinishedBotGame(page);
    expect(
      await shownInRow(page, 'companion', 'h2, p'),
      `${size.width}x${size.height}`
    ).toEqual([
      { text: 'You won', cut: 0 },
      { text: 'Red circle wins by four in a row.', cut: 0 },
    ]);
  }
});

// regression: bot-result-buttons-cut-off-sideways
test('storybook integration: every button after a game against the computer is whole on a phone held sideways', async ({
  page,
}) => {
  for (const size of SIDEWAYS) {
    await page.setViewportSize(size);
    await openFinishedBotGame(page);
    const buttons = await shownInRow(page, 'controls', 'button');
    expect(buttons.map(({ text }) => text)).toContain('Done');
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
    const buttons = await shownInRow(page, 'controls', 'button');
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
