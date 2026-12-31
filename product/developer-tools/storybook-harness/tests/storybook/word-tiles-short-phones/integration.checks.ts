import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (box === null) throw new Error('The element is not drawn');
  return box;
}

async function openStory(page: Page, name: string): Promise<void> {
  await page.goto(
    `/iframe.html?id=screens-games-word-tiles-${name}&viewMode=story`
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

function rowsInView(page: Page): Promise<number> {
  return page
    .getByRole('region', { name: 'Scrollable word board' })
    .evaluate((board) => {
      const view = board.getBoundingClientRect();
      const stage = board.closest('[data-game-board]')?.getBoundingClientRect();
      const end = Math.min(view.bottom, stage?.bottom ?? 0);
      const rows = new Set<number>();
      for (const square of board.querySelectorAll('[data-cell]')) {
        const box = square.getBoundingClientRect();
        if (box.top >= view.top - 1 && box.bottom <= end + 1)
          rows.add(Math.round(box.top));
      }
      return rows.size;
    });
}

const SHORT_PHONES = [
  { width: 414, height: 714, rows: 5 },
  { width: 390, height: 664, rows: 4 },
  { width: 375, height: 667, rows: 4 },
  { width: 360, height: 640, rows: 4 },
  { width: 320, height: 568, rows: 3 },
];
const SHORTER_PHONES = [
  { width: 375, height: 553, rows: 3 },
  { width: 390, height: 480, rows: 3 },
  { width: 320, height: 454, rows: 3 },
];

// regression: word-tiles-against-a-bot-without-a-board
test('storybook integration: word-tiles against a bot shows the board, the letters and Play word on a short phone', async ({
  page,
}) => {
  for (const { width, height, rows } of SHORT_PHONES) {
    const phone = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await openStory(page, 'board-states--against-a-bot');
    expect(await rowsInView(page), phone).toBeGreaterThanOrEqual(rows);
    for (const id of ['rack', 'submit']) {
      const part = await boxOf(page.getByTestId(`game-session-board-${id}`));
      expect(part.y + part.height, `${id} at ${phone}`).toBeLessThanOrEqual(
        height
      );
    }
    const companion = await boxOf(
      page.locator('[data-component="CompanionLine"]')
    );
    const players = await boxOf(page.locator('[data-game-players]'));
    expect(companion.y + companion.height, phone).toBeLessThanOrEqual(
      players.y + 1
    );
  }
});

// regression: word-tiles-play-again-below-the-edge
test('storybook integration: word-tiles keeps Play again on the screen after a game against a bot', async ({
  page,
}) => {
  for (const { width, height, rows } of [...SHORT_PHONES, ...SHORTER_PHONES]) {
    const phone = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await openStory(page, 'board-states--lost-to-a-bot');
    expect(await rowsInView(page), phone).toBeGreaterThanOrEqual(rows);
    const again = await boxOf(
      page.getByRole('button', { name: 'Play again', exact: true })
    );
    expect(again.y + again.height, phone).toBeLessThanOrEqual(height + 1);
  }
});

function squaresWidth(page: Page): Promise<number> {
  return page
    .getByRole('region', { name: 'Scrollable word board' })
    .evaluate((board) => {
      const edges = [...board.querySelectorAll('[data-cell]')].map((square) =>
        square.getBoundingClientRect()
      );
      return (
        Math.max(...edges.map(({ right }) => right)) -
        Math.min(...edges.map(({ left }) => left))
      );
    });
}

// regression: word-tiles-whole-board-leaves-a-strip-free
test('storybook integration: the whole word-tiles board is as wide as the phone when three or four play and for people who watch', async ({
  page,
}) => {
  for (const story of ['three-players', 'four-players', 'watching']) {
    await page.setViewportSize({ width: 390, height: 664 });
    await openStory(page, `board--${story}`);
    for (const width of [390, 375]) {
      const height = width === 390 ? 664 : 553;
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => squaresWidth(page), {
          message: `${story} at ${width}x${height}`,
          timeout: 2000,
        })
        .toBeGreaterThan(width - 24);
    }
  }
});
