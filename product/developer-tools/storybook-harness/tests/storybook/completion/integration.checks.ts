import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import {
  expectActionClearOfBoard,
  expectFinalBoardReachable,
} from './board-reachability';

async function open(
  page: Page,
  story: string,
  viewport: { width: number; height: number },
  family: 'game-sessions' | 'matchmaking' = 'game-sessions'
) {
  await page.setViewportSize(viewport);
  await page.goto(`/iframe.html?id=screens-${family}-${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function box(locator: Locator) {
  const value = await locator.boundingBox();
  if (value === null) throw new Error('Required game surface is missing');
  return value;
}

async function expectOnTop(control: Locator) {
  expect(
    await control.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return hit !== null && element.contains(hit);
    })
  ).toBe(true);
}

const RESULT_ACTION_IDS = [
  'game-session-rematch',
  'game-session-new',
  'game-session-review-start',
  'game-session-back',
  'game-session-accept-rematch',
  'game-session-decline-rematch',
  'game-session-rematch-offered',
  'game-session-rematch-closed',
  'game-session-standings',
] as const;

const RESULT_ACTION_SELECTOR = RESULT_ACTION_IDS.map(
  (id) => `[data-testid="${id}"]`
).join(', ');

async function expectSingleActionsPerSurface(
  dialog: Locator,
  controls: Locator
) {
  await expect(controls).toHaveAttribute('inert', '');
  await expect(controls).toHaveAttribute('aria-hidden', 'true');
  await expect(controls).toHaveCSS('visibility', 'visible');
  await expect(controls).not.toHaveCSS('display', 'none');
  await expect(controls).not.toHaveCSS('opacity', '0');
  expect(
    await controls.locator(RESULT_ACTION_SELECTOR).count()
  ).toBeGreaterThan(0);
  for (const id of RESULT_ACTION_IDS) {
    expect(await dialog.getByTestId(id).count()).toBeLessThanOrEqual(1);
    expect(await controls.getByTestId(id).count()).toBeLessThanOrEqual(1);
  }
  expect(
    await dialog.locator('button[data-variant="solid"]').count()
  ).toBeLessThanOrEqual(1);
  expect(
    await controls.locator('button[data-variant="solid"]').count()
  ).toBeLessThanOrEqual(1);
}

// regression: completed-game-next-actions-below-board
for (const screen of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  for (const state of [
    'you-win',
    'draw',
    'you-placed-second',
    'watcher-sees-result',
    'cancelled',
  ]) {
    test(`storybook integration: ${state} leads with its outcome and next action at ${screen.width}/dark`, async ({
      page,
    }) => {
      await open(page, `result--${state}`, screen);
      const headline = page.getByTestId('game-session-result-headline');
      await expect(headline).toHaveCount(1);
      const dialog = page.getByRole('dialog', { name: 'Game over' });
      const dialogActions = dialog.locator(RESULT_ACTION_SELECTOR);
      const first = await box(dialogActions.first());
      const last = await box(dialogActions.last());
      expect(first.y).toBeGreaterThanOrEqual(0);
      expect(last.y + last.height).toBeLessThanOrEqual(screen.height);
      await expect(
        dialog.getByTestId('game-session-result-headline')
      ).toBeInViewport({ ratio: 1 });
      const board = page.getByTestId('game-session-board');
      const before = await box(board);
      for (const action of await dialogActions.all()) {
        await expect(action).toBeInViewport({ ratio: 1 });
        await expectOnTop(action);
      }
      const controls = page.locator('[data-game-slot="controls"]');
      await expectSingleActionsPerSurface(dialog, controls);
      if (state === 'you-placed-second') {
        await expect(dialog).toContainText(/19\s*–\s*26/);
        await expect(
          dialog.getByText('jordan_plays', { exact: true }).first()
        ).toBeVisible();
      }
      await expect(
        dialog.getByTestId('game-session-history-stats')
      ).toHaveCount(0);
      await expect(dialog.getByTestId('game-session-review-start')).toHaveCount(
        state === 'cancelled' ? 0 : 1
      );
      await dialog.getByTestId('game-result-close').click();
      await expect(dialog).toHaveCount(0);
      await expect(controls).not.toHaveAttribute('inert');
      expect(await box(board)).toEqual(before);
      for (const action of await page.locator(RESULT_ACTION_SELECTOR).all()) {
        await expect(action).toBeInViewport({ ratio: 1 });
        await expectActionClearOfBoard(action, board);
        await expectOnTop(action);
      }
      await page.getByRole('button', { name: 'Game history' }).click();
      const history = page.getByRole('button', { name: 'History and stats' });
      await expect(history).toBeEnabled();
      await expectOnTop(history);
    });
  }
}

test('a four-player rematch keeps Game history reachable on a short landscape screen', async ({
  page,
}) => {
  await open(page, 'result--four-player-rematch-to-answer', {
    width: 568,
    height: 320,
  });
  await page.getByTestId('game-result-close').click();
  const history = page.getByRole('button', { name: 'Game history' });
  await expectOnTop(history);
  await history.click();
  await expectOnTop(page.getByRole('button', { name: 'History and stats' }));
});

for (const [family, story] of [
  ['game-sessions', 'result--rematch-to-answer'],
  ['game-sessions', 'result--four-player-rematch-to-answer'],
  ['matchmaking', 'live-match--rematch-offered'],
  ['matchmaking', 'result--many-players-to-answer'],
] as const) {
  test(`storybook integration: ${story} keeps both rematch replies reachable at 320×454`, async ({
    page,
  }) => {
    await open(page, story, { width: 320, height: 454 }, family);
    const dialog = page.getByRole('dialog', { name: 'Game over' });
    const matched = family === 'matchmaking';
    const prefix = matched ? 'multiplayer' : 'game-session';
    for (const command of [
      'accept-rematch',
      'decline-rematch',
      matched ? 'report' : 'review-start',
    ]) {
      const control = dialog.getByTestId(`${prefix}-${command}`);
      await expect(control).toBeEnabled();
      await expect(control).toBeInViewport({ ratio: 1 });
      await expectOnTop(control);
    }
    await expect(page.getByTestId('multiplayer-new-opponent')).toHaveCount(0);
    await expect(dialog.getByTestId('game-session-history-stats')).toHaveCount(
      0
    );
  });
}

test('a finished online game keeps Review and Report in reach at 320×454', async ({
  page,
}) => {
  await open(
    page,
    'live-match--won',
    { width: 320, height: 454 },
    'matchmaking'
  );
  const dialog = page.getByRole('dialog', { name: 'Game over' });
  for (const command of [
    'new-opponent',
    'offer-rematch',
    'open-moves',
    'report',
  ]) {
    const control = dialog.getByTestId(`multiplayer-${command}`);
    await expect(control).toBeInViewport({ ratio: 1 });
    await expectOnTop(control);
  }
  await dialog.getByTestId('multiplayer-report').click();
  await expect(page.getByTestId('multiplayer-report-send')).toBeVisible();
  await page.getByTestId('multiplayer-report-cancel').click();
  await dialog.getByTestId('game-result-close').click();
  const showResult = page.getByTestId('game-show-result');
  await expect(showResult).toBeInViewport({ ratio: 1 });
  await expectOnTop(showResult);
  await showResult.click();
  await expect(dialog.getByTestId('multiplayer-open-moves')).toBeEnabled();
});

test('closing a four-player result keeps the game details and help above the seats at 320×454', async ({
  page,
}) => {
  await open(page, 'result--four-player-result', { width: 320, height: 454 });
  const board = page.getByTestId('game-session-board');
  const before = await box(board);
  await page.getByTestId('game-result-close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const heading = page.locator('[data-game-heading]');
  await expect(heading.getByRole('heading', { name: 'Hearts' })).toBeInViewport(
    {
      ratio: 1,
    }
  );
  const facts = heading.locator('[data-game-facts]');
  await expect(facts).toContainText('Untimed');
  await expect(facts).toBeInViewport({ ratio: 1 });
  const help = heading.getByRole('button', { name: 'How to play' });
  await expect(help).toBeInViewport({ ratio: 1 });
  await expectOnTop(help);
  expect(await box(board)).toEqual(before);
});

// regression: stage-result-card-covers-last-row
test('storybook integration: closing the literal two-line outcome reveals the final board at 390', async ({
  page,
}) => {
  await open(page, 'result--you-placed-second', { width: 390, height: 844 });
  await expect(page.getByTestId('game-session-outcome')).toContainText(
    'A rematch starts when you both agree.'
  );
  const board = page.getByTestId('game-session-board');
  const before = await box(board);
  await page.getByTestId('game-result-close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await box(board)).toEqual(before);
  const cells = board.locator('[data-cell]');
  await expect(cells).toHaveCount(42);
  for (const cell of await cells.all())
    await expect(cell).toBeInViewport({ ratio: 1 });
});

// regression: game-record-current-selection-labeled-live
for (const sample of [
  { story: 'stage--your-turn', says: null },
  {
    story: 'stage--connection-needed',
    says: 'Moves in this game need a connection.',
  },
  { story: 'stage--offline-local', says: 'Your turn.' },
  { story: 'stage--move-waiting', says: 'when the connection returns' },
  { story: 'stage--stopped', says: 'Game stopped.' },
  { story: 'stage--earlier-move', says: 'Move 3 of 8, Red circle' },
  { story: 'stage--earlier-game', says: 'An earlier game, after move 3' },
  { story: 'result--you-win', says: 'You won' },
])
  for (const width of [390, 1440])
    test(`storybook integration: ${sample.story} says its actual state at ${width}`, async ({
      page,
    }) => {
      await open(page, sample.story, { width, height: 900 });
      const content = page.getByTestId('game-session-content');
      await expect(content.getByText('Live', { exact: true })).toHaveCount(0);
      if (sample.story === 'stage--offline-local')
        await expect(
          page.getByTestId('game-session-connection-needed')
        ).toHaveCount(0);
      if (sample.says !== null)
        await expect(
          page.getByText(sample.says, { exact: false }).first()
        ).toBeVisible();
      if (
        sample.story === 'stage--offline-local' ||
        sample.story === 'stage--connection-needed'
      ) {
        await expect(
          page.getByRole('status', {
            name: 'On this device. Changes sync when connected.',
          })
        ).toBeVisible();
      }
      if (sample.story === 'stage--offline-local') {
        await expect(
          page.getByRole('button', { name: /^Drop in column 1,/ })
        ).toBeEnabled();
        await expect(
          page.getByTestId('game-session-connection-needed')
        ).toHaveCount(0);
      }
      if (sample.story.startsWith('stage--earlier-')) {
        await expect(
          page.getByTestId('game-session-back-to-live')
        ).toBeVisible();
        await expect(
          page.getByTestId('game-session-review-live')
        ).toBeVisible();
      }
    });

// regression: frame-fixture-inactive-board-prompts
for (const story of [
  'result--cancelled',
  'stage--connection-needed',
  'stage--move-waiting',
  'stage--stopped',
  'stage--earlier-move',
  'stage--earlier-game',
  'stage--opponents-turn',
]) {
  test(`storybook integration: ${story} fixture offers no drop instruction`, async ({
    page,
  }) => {
    await open(page, story, { width: 390, height: 844 });
    await expect(
      page.getByText('Pick a column to drop your disc', { exact: true })
    ).toHaveCount(0);
    await expect(
      page
        .getByTestId('game-session-board')
        .locator('button:enabled:not([aria-disabled="true"])')
    ).toHaveCount(0);
  });
}

// regression: completed-game-next-actions-below-board
// regression: game-session-result-covers-resign-done
test('storybook integration: resigning from the game menu goes straight to one outcome with a rematch, then the moves and back', async ({
  page,
}) => {
  await open(page, 'result--finish-from-game-menu', {
    width: 390,
    height: 844,
  });
  await page.getByTestId('game-session-resign').click();
  await page.getByTestId('game-session-resign-confirm').click();
  const dialog = page.getByRole('dialog', { name: 'Game over' });
  await expect(page.getByTestId('game-session-resign-done')).toHaveCount(0);
  await expect(dialog.getByTestId('game-session-result-headline')).toHaveCount(
    1
  );
  await expect(dialog.getByTestId('game-session-rematch')).toHaveCount(1);
  await expect(
    page
      .locator('[data-game-slot="controls"]')
      .getByTestId('game-session-rematch')
  ).toHaveCount(1);
  await expect(page.getByTestId('game-session-result-headline')).toContainText(
    'You lost'
  );
  await expect(page.getByTestId('game-session-outcome')).toContainText(
    'You resigned.'
  );
  await page.getByTestId('game-result-close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByTestId('game-session-review-start').click();
  await expect(page.getByTestId('game-session-reviewing')).toBeVisible();
  await expect(page.getByTestId('game-session-rematch')).toHaveCount(0);
  await page.getByTestId('game-session-back-to-live').click();
  await expect(page.getByTestId('game-session-reviewing')).toHaveCount(0);
  await expect(page.getByTestId('game-session-result-headline')).toHaveCount(1);
});

// regression: game-record-current-selection-labeled-live
test('storybook integration: literal offline play says the connection is needed', async ({
  page,
}) => {
  await open(page, 'stage--connection-needed', { width: 390, height: 844 });
  await expect(
    page.getByTestId('game-session-connection-needed')
  ).toBeVisible();
  await expect(
    page.getByTestId('game-session-content').getByText('Live', { exact: true })
  ).toHaveCount(0);
});

// regression: frame-fixture-inactive-board-prompts
test('storybook integration: literal cancelled board offers no drop instruction', async ({
  page,
}) => {
  await open(page, 'result--cancelled', { width: 390, height: 844 });
  await expect(
    page.getByText('Pick a column to drop your disc', { exact: true })
  ).toHaveCount(0);
  await expect(
    page
      .getByTestId('game-session-board')
      .locator('button:enabled:not([aria-disabled="true"])')
  ).toHaveCount(0);
});

// regression: shared-drawn-geometry-winning-position
// regression: wide-connect-four-result-overlaps-commands
test('storybook integration: literal drawn geometry has no winning line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-game-sessions-stage-board-priority--drawn&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await expect(page.getByTestId('game-session-result-headline')).toContainText(
    'The game was drawn'
  );
  const board = page.getByTestId('game-session-board');
  await expect(board).toHaveAttribute('data-won', 'false');
  await expect(board.locator('[data-winning="true"]')).toHaveCount(0);
  await page.getByTestId('game-result-close').click();
  await expectActionClearOfBoard(
    page.getByTestId('game-session-rematch'),
    board
  );
});

async function boardWidth(page: Page, story: string) {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  return (await box(page.getByTestId('game-session-board'))).width;
}

async function expectCompletedBoard(
  page: Page,
  info: TestInfo,
  story: string,
  liveStory: string
): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 844 });
  const played = await boardWidth(page, liveStory);
  expect(await boardWidth(page, story)).toBe(played);
  const headline = page.getByTestId('game-session-result-headline');
  await expect(headline).toHaveCount(1);
  await expect(headline).toBeInViewport({ ratio: 1 });
  const close = page.getByTestId('game-result-close');
  await close.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const actions = page.locator(
    '[data-testid="game-session-rematch"], [data-testid="game-session-new"], [data-testid="game-session-review-start"]'
  );
  expect(await actions.count()).toBeGreaterThan(0);
  const board = page.getByTestId('game-session-board');
  for (const action of await actions.all()) {
    await expect(action).toBeInViewport({ ratio: 1 });
    await expectActionClearOfBoard(action, board);
  }
  await expect(board.locator('[data-winning="true"]')).toHaveCount(
    story.endsWith('--drawn') ? 0 : 4
  );
  await expectFinalBoardReachable(page, info);
}

test('storybook integration: screens-game-sessions-result--you-win final board is keyboard reachable at 1440x844/dark', async ({
  page,
}, info) => {
  await expectCompletedBoard(
    page,
    info,
    'screens-game-sessions-result--you-win',
    'screens-game-sessions-stage--your-turn'
  );
});

// regression: game-board-room-one-pixel-latches
test('storybook integration: screens-game-sessions-stage-board-priority--win final board is keyboard reachable at 1440x844/dark', async ({
  page,
}, info) => {
  await expectCompletedBoard(
    page,
    info,
    'screens-game-sessions-stage-board-priority--win',
    'screens-game-sessions-stage-board-priority--two-players'
  );
});

test('storybook integration: screens-game-sessions-stage-board-priority--drawn final board is keyboard reachable at 1440x844/dark', async ({
  page,
}, info) => {
  await expectCompletedBoard(
    page,
    info,
    'screens-game-sessions-stage-board-priority--drawn',
    'screens-game-sessions-stage-board-priority--two-players'
  );
});
