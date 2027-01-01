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

test('storybook integration: Word Tiles puzzle keeps seven touch targets on one rack after assigning a blank', async ({
  page,
}) => {
  for (const height of [568, 454]) {
    await page.setViewportSize({ width: 320, height });
    await openStory(page, 'puzzle--enlarged-blank');
    const part = (id: string) => page.getByTestId(`word-tiles-puzzle-${id}`);
    const board = page.getByRole('region', { name: 'Scrollable word board' });
    await expect(board).toBeInViewport({ ratio: 1 });
    const viewport = await boxOf(board);
    expect(viewport.width).toBeGreaterThanOrEqual(7 * 44);
    expect(viewport.height).toBeGreaterThanOrEqual(7 * 44);
    await expect(part('cell-j8')).toHaveText(/S/);
    if (height === 454) await part('submit').scrollIntoViewIfNeeded();
    for (const id of ['rack', 'submit', 'recall']) {
      await expect(part(id)).toBeInViewport({ ratio: 1 });
    }
    await expect(part('submit')).toBeEnabled();
    await part('recall').click();
    await expect(part('submit')).toBeDisabled();
    const tiles = part('rack').getByRole('button');
    await expect(tiles).toHaveCount(7);
    const first = await boxOf(tiles.first());
    for (const tile of await tiles.all()) {
      const box = await boxOf(tile);
      expect(box.y).toBe(first.y);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  }
});

test('storybook integration: Word Tiles puzzle shows each next step without moving the rack', async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openStory(page, 'puzzle--enlarged-blank');
    const part = (id: string) => page.getByTestId(`word-tiles-puzzle-${id}`);
    const rack = part('rack');
    const board = page.getByRole('region', { name: 'Scrollable word board' });
    const layout = () => Promise.all([board, rack, part('submit')].map(boxOf));
    const initial = await layout();
    const checkStep = async (message: string) => {
      const prompt = page.getByText(message, { exact: true });
      await expect(prompt).toHaveCount(1);
      await expect(prompt).toHaveAttribute('role', 'status');
      await expect(prompt).toBeInViewport({ ratio: 1 });
      expect(await layout()).toEqual(initial);
    };
    await part('recall').click();
    await checkStep('Choose a tile, then a square.');
    await rack.getByRole('button', { name: 'S, 1 point' }).click();
    await checkStep('Choose an empty square.');
    await part('cell-j8').click();
    await checkStep('CATS 8 = 8 points');
    await expect(part('submit')).toBeEnabled();
    await part('cell-j8').click();
    await checkStep('Choose a tile, then a square.');
    await expect(part('submit')).toBeDisabled();
  }
});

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

async function checkBotControls(page: Page) {
  const board = page.getByRole('region', { name: 'Scrollable word board' });
  await expect(board).toBeInViewport({ ratio: 0.99 });
  await expect(
    page.locator('[data-stage-status]').getByText(/Your turn/)
  ).toBeInViewport({ ratio: 0.99 });
  for (const id of [
    'game-session-board-rack',
    'game-session-board-submit',
    'play-bots-hint',
    'game-session-commands',
    'play-bots-resign-now',
  ]) {
    const control = page.getByTestId(id);
    await expect(control).toBeInViewport({ ratio: 0.99 });
    expect((await boxOf(control)).height, id).toBeGreaterThanOrEqual(44);
  }
}

test('storybook integration: Word Tiles keeps bot help, the turn and the rack reachable on the shortest phones', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openStory(page, 'board-states--against-a-bot');
  await checkBotControls(page);
  const board = page.getByRole('region', { name: 'Scrollable word board' });
  const before = await boxOf(board);
  await page.getByRole('button', { name: 'Show the whole message' }).click();
  const message = page.locator('[data-speech-room] p');
  await expect(message).toContainText('two words at once.');
  await expect(message).toBeInViewport({ ratio: 0.99 });
  await page
    .getByRole('button', { name: 'Show less of the message' })
    .press('Enter');
  expect(await boxOf(board)).toEqual(before);
  for (const { width, height } of SHORTER_PHONES) {
    await page.setViewportSize({ width, height });
    await checkBotControls(page);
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
