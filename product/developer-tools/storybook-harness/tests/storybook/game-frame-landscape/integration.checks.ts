import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

test.use({ trace: 'retain-on-failure', hasTouch: true });

async function openStory(page: Page, id: string, globals = '') {
  const options = globals ? `&globals=${globals}` : '';
  await page.goto(`/iframe.html?id=${id}&viewMode=story${options}`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function box(page: Page, selector: string, index = 0) {
  const rect = await page.locator(selector).nth(index).boundingBox();
  if (!rect) throw new Error(`Missing ${selector}`);
  return rect;
}

async function checkLandscapeFrame(page: Page) {
  await page.setViewportSize({ width: 844, height: 390 });
  await openStory(page, 'screens-games-chess-board--your-turn');
  const board = await box(page, '[data-game-board]');
  for (const seat of await page
    .locator('[data-component="GamePlayerChip"]')
    .all()) {
    await expect(seat).toBeInViewport({ ratio: 1 });
    const bounds = await seat.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(board.x + board.width);
  }
  const actions = await box(page, '[data-testid="space-flip-board"]');
  expect(actions.x).toBeGreaterThanOrEqual(board.x + board.width);
  expect(actions.y + actions.height).toBeLessThanOrEqual(390);
  for (const square of ['a1', 'h8']) {
    const cell = page.locator(`[data-square="${square}"]`);
    await cell.scrollIntoViewIfNeeded();
    await expect(cell).toBeInViewport({ ratio: 1 });
    expect(
      (await box(page, `[data-square="${square}"]`)).width
    ).toBeGreaterThanOrEqual(32);
    expect(await box(page, '[data-testid="space-flip-board"]')).toEqual(
      actions
    );
  }
}

// regression: game-frame-board-below-short-landscape-fold
test('storybook integration: chess game frame 844x390 keeps board, seats and actions in view', async ({
  page,
}) => {
  await checkLandscapeFrame(page);
});

for (const [view, story] of [
  ['hostMirror', 'your-turn'],
  ['guestHostOffline', 'your-turn'],
  ['guestHostOffline', 'timed'],
] as const) {
  test(`storybook integration: read-only chess keeps both players and the turn visible as ${view} (${story})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 480, height: 320 });
    await openStory(
      page,
      `screens-games-chess-board--${story}`,
      `spaceViewpoint:${view}`
    );
    const board = await box(page, '[data-component="ChessBoard"]');
    const players = page.locator('[data-game-players]').getByRole('listitem');
    await expect(players).toHaveCount(2);
    for (const player of await players.all()) {
      await expect(player).toBeInViewport({ ratio: 1 });
      if (story === 'timed') {
        await expect(
          player.locator('[data-component="GameClock"]')
        ).toBeInViewport({ ratio: 1 });
      }
    }
    await expect(page.getByTestId('game-session-status')).toBeInViewport({
      ratio: 1,
    });
    const actions = await box(page, '[data-view-actions]');
    expect(board.width).toBeGreaterThanOrEqual(160);
    expect(board.y + board.height).toBeLessThanOrEqual(actions.y);
  });
}

test('storybook integration: the chess reconnect notice clears the board and side panel content', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openStory(
    page,
    'screens-games-chess-board--your-turn',
    'spaceViewpoint:guestHostOffline'
  );
  const notice = page.locator('[data-component="SpaceSessionNotice"]');
  await expect(notice).toContainText('Reconnecting automatically');
  await expect(notice).toBeInViewport({ ratio: 1 });
  const toast = await box(page, '[data-component="SpaceSessionNotice"]');
  const board = await box(page, '[data-component="ChessBoard"]');
  expect(board.width).toBeGreaterThanOrEqual(650);
  expect(toast.x).toBeGreaterThanOrEqual(board.x + board.width);
  const turn = await box(page, '[data-stage-status]');
  expect(toast.y).toBeGreaterThanOrEqual(turn.y + turn.height);
  await page.getByTestId('space-focus-board').click();
  await expect(page.locator('[data-game-players]')).toBeHidden();
  const focused = await box(page, '[data-component="ChessBoard"]');
  expect(focused.width).toBeGreaterThanOrEqual(board.width);
  await expect(notice).toBeInViewport({ ratio: 1 });
  expect(
    (await box(page, '[data-component="SpaceSessionNotice"]')).x
  ).toBeGreaterThanOrEqual(focused.x + focused.width);
});

for (const width of [320, 1440]) {
  test(`storybook integration: names and game actions at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const story of [
      'screens-games-chess-board--your-turn',
      'screens-games-chess-board--spectator-view',
      'screens-matchmaking-stage--long-name',
    ]) {
      await openStory(page, story);
      const names = page.locator('[data-component="GamePlayerChip"] [title]');
      await expect(names.first()).toBeVisible();
      const mayCutShort =
        width === 320 && story === 'screens-matchmaking-stage--long-name';
      for (const name of await names.all()) {
        expect(
          await name.evaluate(
            (node, cuts) =>
              node.scrollWidth <= node.clientWidth ||
              (cuts &&
                getComputedStyle(node).textOverflow === 'ellipsis' &&
                node.getAttribute('title') === node.textContent),
            mayCutShort
          )
        ).toBe(true);
      }
      const actions = page.locator(
        '[data-component="GameCommandBar"] button:visible, [data-testid="space-flip-board"]:visible'
      );
      await expect(actions.first()).toBeVisible();
      const board = await box(page, '[data-game-board]');
      for (const action of await actions.all()) {
        await expect(action).toBeInViewport({ ratio: 1 });
        const bounds = await action.boundingBox();
        if (!bounds) throw new Error('Missing game action');
        expect(
          bounds.y >= board.y + board.height - 1 ||
            bounds.y + bounds.height <= board.y + 1 ||
            bounds.x >= board.x + board.width - 1 ||
            bounds.x + bounds.width <= board.x + 1
        ).toBe(true);
      }
    }
  });
}
