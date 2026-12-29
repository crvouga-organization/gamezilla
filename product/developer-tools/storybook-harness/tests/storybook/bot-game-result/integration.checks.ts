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

async function openFinishedBotGame(page: Page): Promise<void> {
  await page.goto(
    '/iframe.html?id=screens-game-sessions-result--bot-opponent&viewMode=story'
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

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
