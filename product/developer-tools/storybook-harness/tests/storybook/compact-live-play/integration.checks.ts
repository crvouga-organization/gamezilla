import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const upright = { width: 320, height: 454 };
const sideways = { width: 568, height: 320 };

async function openLargeGame(page: Page, story: string) {
  await page.setViewportSize(upright);
  await page.addInitScript(() => {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        document.documentElement.style.fontSize = '200%';
      },
      { once: true }
    );
  });
  await page.goto(`/iframe.html?id=screens-games-${story}&viewMode=story`);
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true', {
    timeout: 15_000,
  });
  await expect(root).toHaveAttribute('data-story-status', 'success');
}

async function expectPlayers(page: Page, count: number) {
  const players = page.locator('[data-player-rail] [role="listitem"]');
  await expect(players).toHaveCount(count);
  for (const player of await players.all()) {
    await expect(player).toBeInViewport({ ratio: 0.99 });
  }
  await expect(page.getByTestId('game-session-resign')).toBeInViewport({
    ratio: 0.99,
  });
}

test('storybook integration: at 200% text both paddles respond on a phone after rotation', async ({
  page,
}) => {
  await openLargeGame(page, 'pong-stage--shared-paddle-movement');
  const court = page.getByTestId('game-session-board');
  for (const screen of [upright, sideways, upright]) {
    await page.setViewportSize(screen);
    await expectPlayers(page, 2);
    await expect(court).toBeInViewport({ ratio: 0.99 });
    const heading = await page.locator('[data-game-heading]').boundingBox();
    const players = await page.locator('[data-game-players]').boundingBox();
    if (!heading || !players)
      throw new Error('Missing Pong heading or players');
    expect(heading.y + heading.height).toBeLessThanOrEqual(players.y + 1);
    await expect
      .poll(async () => (await court.boundingBox())?.width)
      .toBeGreaterThanOrEqual(screen === sideways ? 260 : 180);
  }
  for (const [side, key] of [
    ['first', 's'],
    ['second', 'ArrowDown'],
  ] as const) {
    const paddle = page.getByTestId(`game-session-board-${side}-paddle`);
    const before = Number(await paddle.getAttribute('y'));
    await page.keyboard.press(key);
    await expect(court).toBeFocused();
    expect(Number(await paddle.getAttribute('y'))).toBeGreaterThan(before);
  }
});

test('storybook integration: at 200% text three riders and both steering regions fit beside the Light Cycles arena', async ({
  page,
}) => {
  await openLargeGame(page, 'light-cycles-stage--shared-countdown');
  const arena = page.getByTestId('game-session-board-arena-drawing');
  for (const screen of [upright, sideways]) {
    await page.setViewportSize(screen);
    await expectPlayers(page, 3);
    await expect(arena).toBeInViewport({ ratio: 0.99 });
    await expect
      .poll(async () => (await arena.boundingBox())?.width)
      .toBeGreaterThanOrEqual(screen === sideways ? 240 : 140);
    await expect(
      page.getByTestId('game-session-board-arena-touch-regions')
    ).toBeInViewport({ ratio: 0.99 });
  }
});

test('storybook integration: four Quoridor players keep a playable board after rotation at 200% text', async ({
  page,
}) => {
  await openLargeGame(page, 'quoridor-four--opening');
  await page.setViewportSize(sideways);
  await expectPlayers(page, 4);
  const board = page.getByTestId('game-session-board');
  await expect(board).toBeInViewport({ ratio: 0.99 });
  const origin = page.getByTestId('game-session-board-action-e1');
  const next = page.getByTestId('game-session-board-action-e2');
  const pawn = await origin.getAttribute('data-identity');
  if (!pawn) throw new Error('Expected an opening pawn on e1');
  await expect
    .poll(async () => (await next.boundingBox())?.width)
    .toBeGreaterThanOrEqual(24);
  await next.click();
  await expect(next).toHaveAttribute('data-identity', pawn);
});

test('storybook integration: at 200% text the Battleship toolbar leaves every column open after rotation', async ({
  page,
}) => {
  await openLargeGame(page, 'battleship-board--opening');
  await page.setViewportSize(sideways);
  await expectPlayers(page, 2);
  const edge = page.getByTestId('game-session-board-target-j1');
  const bottom = page.getByTestId('game-session-board-target-j10');
  await expect(bottom).toBeInViewport({ ratio: 0.99 });
  await expect(edge).toBeInViewport({ ratio: 0.99 });
  const toolbar = page.locator('[data-component="SpaceBar"]');
  await expect
    .poll(async () => {
      const top = await toolbar.boundingBox();
      const cell = await edge.boundingBox();
      if (!top || !cell)
        throw new Error('Missing space toolbar or firing square');
      return top.x - (cell.x + cell.width);
    })
    .toBeGreaterThanOrEqual(-1);
  await page.getByTestId('game-session-board-view-own').click();
  await expect(edge).toBeHidden();
  await page.getByTestId('game-session-board-view-target').click();
  await edge.click({ trial: true });
});

test('storybook integration: Pop Out keeps both names, the companion and all columns on a phone at 200% text', async ({
  page,
}) => {
  await openLargeGame(page, 'connect-four-variants--pop-out-defense');
  const board = page.getByTestId('game-session-board');
  const guide = page.locator('[data-game-slot="companion"]');
  const names = page.locator('[data-player-rail] [data-chip-name]');
  for (const screen of [upright, { width: 375, height: 553 }]) {
    await page.setViewportSize(screen);
    await expect(guide).toBeInViewport({ ratio: 0.99 });
    await expect(guide).toContainText('Pop column 2');
    await expect(board).toBeInViewport({ ratio: 0.99 });
    const first = page.getByTestId('game-session-board-column-1');
    await expect
      .poll(async () => (await first.boundingBox())?.width)
      .toBeGreaterThanOrEqual(24);
    await expect(names).toHaveCount(2);
    for (const name of await names.all()) {
      await expect(name).toBeInViewport({ ratio: 0.99 });
      expect((await name.boundingBox())?.width).toBeGreaterThan(24);
    }
    await expect(
      page.getByTestId('game-session-board-column-7')
    ).toBeInViewport({ ratio: 0.99 });
  }
});

test('storybook integration: final scores and the missed return stay together when text doubles', async ({
  page,
}) => {
  await openLargeGame(page, 'pong-stage--retry-last-missed-return');
  const players = page.locator('[data-player-rail] [role="listitem"]');
  const retry = page.getByRole('button', {
    name: 'Retry your last missed return',
  });
  const summary = page.getByTestId('game-session-board-status');
  for (const size of [
    upright,
    { width: 375, height: 553 },
    { width: 390, height: 844 },
    sideways,
  ]) {
    await page.setViewportSize(size);
    await expect(players).toHaveCount(2);
    for (const player of await players.all()) {
      await expect(player).toBeInViewport({ ratio: 0.99 });
      await expect(player).toContainText('Points');
    }
    await expect(page.locator('[data-game-slot="companion"]')).toBeInViewport({
      ratio: 0.99,
    });
    await expect(summary).toBeInViewport({ ratio: 0.99 });
    await expect(summary).toContainText('Final score 0–1');
    await expect(summary).toContainText('Recover toward center');
    await expect(retry).toBeInViewport({ ratio: 0.99 });
    await retry.click({ trial: true });
    await expect(
      page.getByRole('button', { name: 'Play again', exact: true })
    ).toBeInViewport({ ratio: 0.99 });
  }
  await retry.click();
  await expect(page.getByTestId('pong-retry')).toBeFocused();
  await page.getByRole('button', { name: 'Back to results' }).click();
  await expect(retry).toBeFocused();
});

async function playOpeningWord(page: Page) {
  await openLargeGame(page, 'word-tiles-board--two-player-match');
  await page.setViewportSize(sideways);
  const game = (id: string) => page.getByTestId('game-session-board-' + id);
  const tiles = game('rack').getByRole('button');
  await expect(tiles).toHaveCount(7);
  for (const tile of await tiles.all()) {
    await expect(tile).toBeInViewport({ ratio: 0.99 });
    await expect
      .poll(async () => (await tile.boundingBox())?.width)
      .toBeGreaterThanOrEqual(44);
  }
  await expect(game('more')).toBeInViewport({ ratio: 0.99 });
  for (const [i, square] of ['g8', 'h8', 'i8'].entries()) {
    await tiles.nth(i).click();
    await expect(game('cell-' + square)).toBeInViewport({ ratio: 0.99 });
    await game('cell-' + square).click();
    await expect(game('more')).toBeInViewport({ ratio: 0.99 });
  }
  await expect(game('status')).toContainText('CAT');
  await expect(game('submit')).toBeInViewport({ ratio: 0.99 });
  await expect(game('more')).toBeInViewport({ ratio: 0.99 });
  await game('submit').click();
  await expect(page.locator('[data-player-rail]')).toContainText('Score 10');
}

for (const hasTouch of [true, false]) {
  test.describe(hasTouch ? 'touch' : 'mouse', () => {
    test.use({ hasTouch });
    test('storybook integration: the whole rack and move controls fit beside a word at 200% text', async ({
      page,
    }) => {
      await playOpeningWord(page);
    });
  });
}
