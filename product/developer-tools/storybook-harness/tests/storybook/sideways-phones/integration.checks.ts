import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

type Size = { readonly width: number; readonly height: number };

const UNDER_BROWSER_BARS = [
  { width: 844, height: 340 },
  { width: 667, height: 331 },
  { width: 800, height: 280 },
  { width: 740, height: 280 },
];
const LARGE_PHONES = [
  { width: 915, height: 332 },
  { width: 932, height: 381 },
  { width: 956, height: 390 },
];
const FULL_SCREEN = [
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];
const SIDEWAYS = [...UNDER_BROWSER_BARS, ...LARGE_PHONES, ...FULL_SCREEN];

const CARDS = '[data-game-players] [data-chip-frame]';
const BUTTONS = '[data-game-slot="controls"] button';
const DIALOG = '[data-component="GameResultDialog"]';

async function openStory(page: Page, id: string): Promise<void> {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

function notWhole(page: Page, parts: string): Promise<string[]> {
  return page.locator(parts).evaluateAll((elements) => {
    const whole = (element: Element): boolean => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const middle = (left + right) / 2;
      const centre = (top + bottom) / 2;
      const edges: readonly (readonly [number, number])[] = [
        [middle, top + 3],
        [middle, bottom - 3],
        [left + 3, centre],
        [right - 3, centre],
      ];
      return edges.every(([x, y]) =>
        element.contains(document.elementFromPoint(x, y))
      );
    };
    const shown = elements.filter((element) => element.checkVisibility());
    if (shown.length === 0) return ['nothing is shown'];
    return shown
      .filter((element) => !whole(element))
      .map(
        (element) =>
          element.getAttribute('aria-label') ?? element.textContent.trim()
      );
  });
}

async function expectWhole(
  page: Page,
  sizes: readonly Size[],
  parts: string
): Promise<void> {
  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect
      .poll(() => notWhole(page, parts), {
        message: `${size.width}x${size.height}`,
        timeout: 2000,
      })
      .toEqual([]);
  }
}

async function expectOneLine(
  page: Page,
  sizes: readonly Size[],
  words: string
): Promise<void> {
  const label = page
    .locator(`${BUTTONS} [data-button-label]`)
    .filter({ hasText: words });
  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect
      .poll(async () => (await label.boundingBox())?.height, {
        message: `${words} at ${size.width}x${size.height}`,
        timeout: 2000,
      })
      .toBeLessThan(30);
  }
}

async function closeResult(page: Page): Promise<void> {
  const dialog = page.locator(DIALOG);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
}

// regression: bot-game-cards-cut-on-low-screens
test('storybook integration: a game against the computer shows both players whole on a phone held sideways', async ({
  page,
}) => {
  for (const story of [
    'screens-games-battleship-board--vs-bot',
    'screens-game-sessions-turns--bot-game-sending-move',
  ]) {
    await openStory(page, story);
    await expectWhole(page, UNDER_BROWSER_BARS, `${CARDS}, ${BUTTONS}`);
  }
});

// regression: second-player-hidden-on-low-screens
test('storybook integration: a game between people shows both players whole on a phone held sideways', async ({
  page,
}) => {
  for (const story of [
    'screens-matchmaking-live-match--your-turn',
    'screens-games-quoridor-four--mid-game',
  ]) {
    await openStory(page, story);
    await expectWhole(page, SIDEWAYS, CARDS);
  }
  await openStory(page, 'screens-matchmaking-result--after-the-game');
  await closeResult(page);
  await expectWhole(page, SIDEWAYS, CARDS);
});

// regression: resign-out-of-view-on-large-phones
test('storybook integration: a large phone held sideways shows every button of a game between people', async ({
  page,
}) => {
  for (const story of [
    'screens-game-sessions-turns--secret-choices',
    'screens-matchmaking-live-match--your-turn',
  ]) {
    await openStory(page, story);
    await expectWhole(page, LARGE_PHONES, `${CARDS}, ${BUTTONS}`);
  }
});

// regression: result-card-hides-its-buttons-sideways
test('storybook integration: the result card shows every button on a phone held sideways', async ({
  page,
}) => {
  for (const story of [
    'screens-game-sessions-result--you-win',
    'screens-game-sessions-result--four-player-result',
    'screens-matchmaking-result--rematch-offered',
  ]) {
    await openStory(page, story);
    await expect(page.locator(DIALOG)).toBeVisible();
    await expectWhole(page, SIDEWAYS, `${DIALOG} button`);
  }
});

// regression: buttons-under-the-main-button-cut-sideways
test('storybook integration: the buttons beside the main one are whole on a phone held sideways', async ({
  page,
}) => {
  for (const story of [
    'screens-game-sessions-turns--step-with-keys',
    'screens-matchmaking-live-match--earlier-position',
  ]) {
    await openStory(page, story);
    await expectWhole(page, SIDEWAYS, BUTTONS);
  }
  for (const story of [
    'screens-game-sessions-result--you-win',
    'screens-games-word-tiles-board-states--game-over-after-scoreless-turns',
  ]) {
    await openStory(page, story);
    await closeResult(page);
    await expectWhole(page, SIDEWAYS, BUTTONS);
    await expectOneLine(page, SIDEWAYS, 'Rematch');
  }
});

// regression: finished-match-buttons-run-off-the-side
test('storybook integration: no button leaves the side of the screen after an online match on a phone held sideways', async ({
  page,
}) => {
  for (const story of [
    'screens-matchmaking-live-match--won',
    'screens-matchmaking-result--many-players',
  ]) {
    await openStory(page, story);
    await closeResult(page);
    await expectWhole(page, SIDEWAYS, BUTTONS);
  }
});

const FLEETS = '[data-paired-panels] [data-switch-placement] button:visible';

// regression: battleship-switch-below-the-edge-sideways
test('storybook integration: Battleship shows the whole sea and the switch between the fleets on a phone held sideways', async ({
  page,
}) => {
  for (const story of [
    'screens-games-battleship-board--vs-bot',
    'screens-games-battleship-board--your-turn',
    'screens-games-battleship-board--watching',
  ]) {
    await openStory(page, story);
    await expectWhole(page, SIDEWAYS, FLEETS);
  }
});

function lettersOnTheLines(page: Page): Promise<string[]> {
  return page
    .locator('[data-paired-panels] [data-corner="column"]:visible')
    .evaluateAll((letters) => {
      if (letters.length === 0) return ['nothing is shown'];
      return letters
        .filter((letter) => {
          const words = document.createRange();
          words.selectNodeContents(letter);
          const square = letter.parentElement;
          if (square === null) throw new Error('A letter has no square');
          const line = square.getBoundingClientRect().right;
          return line - words.getBoundingClientRect().right < 3;
        })
        .map((letter) => letter.textContent.trim());
    });
}

// regression: battleship-column-letters-on-the-lines
test('storybook integration: the letters of the Battleship columns stand clear of the lines on a phone', async ({
  page,
}) => {
  await openStory(page, 'screens-games-battleship-board--vs-bot');
  for (const size of [...SIDEWAYS, { width: 390, height: 664 }]) {
    await page.setViewportSize(size);
    await expect
      .poll(() => lettersOnTheLines(page), {
        message: `${size.width}x${size.height}`,
        timeout: 2000,
      })
      .toEqual([]);
  }
});

const SHIPS = '[data-component="BattleshipShipDock"] > label';
const HINT = '[data-testid="game-session-setup-guidance"]';
const CORNERS = ['a1', 'j1', 'a10', 'j10']
  .map((cell) => `[data-testid="game-session-setup-cell-${cell}"]`)
  .join(', ');
const SHIP_TOOLS =
  '[data-component="BattleshipDeployment"] [data-component="GameActions"] button';

// regression: battleship-ships-to-place-below-the-edge
test('storybook integration: Battleship shows the ships to place beside the sea on a phone held sideways', async ({
  page,
}) => {
  await openStory(
    page,
    'screens-games-battleship-setup--setup-screen-fleet-incomplete'
  );
  await expectWhole(page, SIDEWAYS, `${SHIPS}, ${HINT}`);
  await expectWhole(
    page,
    SIDEWAYS.filter(({ height }) => height > 300),
    CORNERS
  );
  await expectWhole(
    page,
    [{ width: 844, height: 340 }, { width: 844, height: 390 }, ...LARGE_PHONES],
    SHIP_TOOLS
  );
});
