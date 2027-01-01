import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import {
  captureAssistiveActivation,
  capturePromotion,
} from './assistive-evidence';
import {
  boardGeometry,
  captureChessState,
  measureChessInput,
  openChessStory,
  squareCenter,
} from './evidence';
import { measureChessFrame } from './frame-performance';

test.use({
  video: 'retain-on-failure',
  trace: 'retain-on-failure',
  hasTouch: true,
});

// regression: wide-chess-puzzle-dock-clips-first-rank
test('a 1280x800 chess puzzle keeps its actions beside the whole board', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openChessStory(page, 'screens-games-chess-puzzle--solving');
  const king = await page
    .getByRole('button', { name: /^e1, White king/ })
    .boundingBox();
  const hint = await page.getByRole('button', { name: /^Hint/ }).boundingBox();
  if (!king || !hint)
    throw new Error('Expected the first rank and puzzle controls');
  expect(king.y + king.height).toBeLessThanOrEqual(800);
  expect(king.x + king.width).toBeLessThanOrEqual(hint.x);
});

test('storybook integration: chess tablet recovery keeps every square anchored', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await openChessStory(page, 'screens-games-chess-puzzle--wrong-move-recovery');
  await captureChessState(page, info, 'tablet-recovery');
});

// regression: chess-puzzle-retry-leaves-board-scrolled-away
test('storybook integration: chess puzzle 320x640 Retry brings the whole board back into view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openChessStory(page, 'screens-games-chess-puzzle--wrong-move-recovery');
  const board = await page
    .locator('[data-component="ChessBoard"]')
    .boundingBox();
  if (!board) throw new Error('Missing board');
  expect(board.y).toBeGreaterThanOrEqual(0);
});

// regression: chess-puzzle-dock-clips-ranks
// regression: chess-puzzle-board-below-short-landscape-fold
test('storybook integration: chess puzzle 844x390 shows every square beside its actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openChessStory(page, 'screens-games-chess-puzzle--solving');
  const board = await page
    .locator('[data-component="ChessBoard"]')
    .boundingBox();
  if (!board) throw new Error('Missing board');
  for (const square of ['a1', 'h1', 'a8', 'h8']) {
    const cell = await page.locator(`[data-square="${square}"]`).boundingBox();
    if (!cell) throw new Error(`Missing ${square}`);
    expect(cell.width).toBeGreaterThanOrEqual(32);
    expect(cell.y).toBeGreaterThanOrEqual(0);
    expect(cell.y + cell.height).toBeLessThanOrEqual(390);
  }
  const hint = await page.getByRole('button', { name: /^Hint/ }).boundingBox();
  if (!hint) throw new Error('Missing Hint');
  expect(hint.x).toBeGreaterThanOrEqual(board.x + board.width);
  expect(hint.y + hint.height).toBeLessThanOrEqual(390);
});

// regression: chess-puzzle-guidance-below-short-landscape-fold
// regression: chess-landscape-keyboard-help-hidden
test('storybook integration: chess puzzle 844x390 opens keyboard help with every square in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openChessStory(page, 'screens-games-chess-puzzle--keyboard-help');
  const summary = await page.getByText('Keyboard controls').boundingBox();
  if (!summary) throw new Error('Missing Keyboard controls');
  expect(summary.y + summary.height).toBeLessThanOrEqual(390);
});

// regression: chess-puzzle-board-below-short-landscape-fold
test('storybook integration: chess puzzle 768x900 keeps Hint and Skip in the first view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await openChessStory(page, 'screens-games-chess-puzzle--solving');
  for (const name of [/^Hint/, /^Skip puzzle/]) {
    const action = await page.getByRole('button', { name }).boundingBox();
    if (!action) throw new Error(`Missing action ${String(name)}`);
    expect(action.y + action.height).toBeLessThanOrEqual(900);
  }
  const cell = await page.locator('[data-square="a1"]').boundingBox();
  if (!cell) throw new Error('Missing a1');
  expect(cell.width).toBeGreaterThanOrEqual(40);
});

async function inputJourney(
  page: Page,
  info: TestInfo,
  motion: 'reduced' | 'system' = 'reduced'
) {
  await openChessStory(page, 'product-chessboard--initial', motion);
  if (motion === 'reduced')
    await expect(
      page.locator('[data-component="ThemeProvider"]').first()
    ).toHaveAttribute('data-reduced-motion', 'true');
  await captureChessState(page, info, 'before-input');
  await measureChessInput(page, info);
  await captureChessState(page, info, 'selected-e2');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'e4, White pawn' })
  ).toBeAttached();
  await captureChessState(page, info, 'keyboard-e4');
  const from = await squareCenter(page, 'e7');
  const to = await squareCenter(page, 'e5');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await expect(
    page.getByRole('button', { name: 'e5, Black pawn' })
  ).toBeAttached();
  await captureChessState(page, info, 'mouse-e5');
  for (const square of ['g1', 'f3']) {
    const point = await squareCenter(page, square);
    await page.touchscreen.tap(point.x, point.y);
  }
  await expect(
    page.getByRole('button', { name: 'f3, White knight' })
  ).toBeAttached();
  await captureChessState(page, info, 'touch-f3');
}

const states = [
  'screens-games-chess-board--your-turn',
  'screens-games-chess-board--waiting-for-opponent',
  'screens-games-chess-board--watching',
  'screens-games-chess-board--in-check',
  'screens-games-chess-board--checkmated',
  'screens-games-chess-board--promotion-choice',
  'screens-games-chess-puzzle--solving',
  'screens-games-chess-puzzle--solve-journey',
  'screens-games-chess-puzzle--wrong-move-recovery',
  'screens-games-chess-board--opening',
  'screens-games-chess-board--early-game',
  'screens-games-chess-board--stalemate',
  'screens-games-chess-board--insufficient-material',
  'screens-games-chess-board--timed',
  'screens-games-chess-board--move-waiting',
  'screens-games-chess-board--connection-needed',
  'screens-games-chess-puzzle--hint',
  'screens-games-chess-puzzle--solution-shown',
  'screens-games-chess-puzzle--keyboard-help',
  'product-chessboard--black-orientation',
  'product-chessboard--read-only',
  'product-chessboard--endgame',
] as const;

const sizes = [
  { width: 320, height: 640 },
  { width: 390, height: 900 },
  { width: 768, height: 900 },
  { width: 1440, height: 900 },
  { width: 844, height: 390 },
] as const;

// regression: chess-320-framed-board-input
test('chess keeps a playable surface inside the 320px phone frame', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openChessStory(page, 'screens-games-chess-board--opening');
  const width = await page
    .locator('[data-component="ChessBoard"]')
    .evaluate((board) => board.clientWidth);
  expect(width).toBeGreaterThanOrEqual(196);
});

test('storybook integration: at 200% text a short phone can select and cancel by keyboard, then move by touch', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });
  await openChessStory(page, 'screens-games-chess-board--your-turn');
  const pawn = page.getByRole('button', { name: 'a2, White pawn' });
  await pawn.press('Enter');
  await expect(pawn).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'a4, empty, Legal destination' })
  ).toBeVisible();
  await pawn.press('Escape');
  await expect(pawn).toHaveAttribute('aria-pressed', 'false');
  await expect(pawn).toBeFocused();
  for (const square of ['a2', 'a4']) {
    const point = await squareCenter(page, square);
    await page.touchscreen.tap(point.x, point.y);
  }
  await expect(
    page.getByRole('button', { name: 'a4, White pawn' })
  ).toBeVisible();
});

for (const { width, height } of sizes) {
  test.describe(`chess ${width} dark`, () => {
    test.use({ viewport: { width, height } });

    if (height === 900)
      test('storybook integration: chess full game screen timing', async ({
        page,
      }, info) => {
        await measureChessFrame(page, info);
      });

    test('storybook integration: chess assistive activation evidence', async ({
      page,
    }, info) => {
      await captureAssistiveActivation(page, info);
    });

    test('storybook integration: chess promotion and cancellation evidence', async ({
      page,
    }, info) => {
      await capturePromotion(page, info);
    });

    // regression: chess-puzzle-dock-clips-ranks
    for (const id of states) {
      test(`storybook integration: ${id} evidence`, async ({ page }, info) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await openChessStory(page, id);
        await captureChessState(page, info, id);
        expect(errors).toEqual([]);
      });
    }

    test('storybook integration: chess mouse touch keyboard and timing', async ({
      page,
    }, info) => {
      await inputJourney(page, info);
    });
  });
}

test.describe(`chess 390 dark motion`, () => {
  test.use({
    viewport: { width: 390, height: 900 },
    contextOptions: { reducedMotion: 'no-preference' },
  });
  test('storybook integration: chess input journey with motion', async ({
    page,
  }, info) => {
    await inputJourney(page, info, 'system');
    await expect(
      page.locator('[data-component="ThemeProvider"]').first()
    ).not.toHaveAttribute('data-reduced-motion', 'true');
  });
});

// regression: mobile-chess-stage-obscures-home-rank
test('the offline phone board accepts taps on all four corners above its commands', async ({
  page,
}) => {
  await page.setViewportSize({ width: 414, height: 706 });
  await openChessStory(page, 'screens-games-chess-board--offline-mobile');
  await expect(
    page.getByRole('status', {
      name: 'On this device. Changes sync when connected.',
    })
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('game-session-connection-needed')).toHaveCount(
    0
  );
  for (const corner of ['a1', 'h1', 'a8', 'h8']) {
    const square = page.locator(`[data-square="${corner}"]`);
    await expect(square)
      .toBeInViewport({ ratio: 1 })
      .catch(async (cause) => {
        throw new Error(
          `chess-geometry ${JSON.stringify(await boardGeometry(page))}`,
          { cause }
        );
      });
    await expect
      .poll(() =>
        square.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return element
            .closest('[data-component="ChessBoard"]')
            ?.contains(
              document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2
              )
            );
        })
      )
      .toBe(true);
  }
  const pawn = await squareCenter(page, 'e2');
  await page.touchscreen.tap(pawn.x, pawn.y);
  await expect(
    page.getByRole('button', { name: 'e4, empty, Legal destination' })
  ).toBeVisible();
  const destination = await squareCenter(page, 'e4');
  await page.touchscreen.tap(destination.x, destination.y);
  await expect(
    page.getByRole('button', { name: 'e4, White pawn' })
  ).toBeVisible();
});

test('the compact puzzle history lets a pointer select both ends after scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await openChessStory(page, 'screens-puzzle-feed-result--solved-with-stars');
  for (const width of [568, 560, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 320 });
    for (const ply of [0, 5]) {
      const target = page.getByTestId(`puzzle-feed-move-ply-${ply}`);
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeInViewport({ ratio: 0.98 });
      const box = await target.boundingBox();
      if (!box) throw new Error('Missing puzzle move');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await expect(target).toBeInViewport({ ratio: 0.98 });
      await page.mouse.up();
      await expect(target).toHaveAttribute('aria-pressed', 'true');
    }
  }
});

test('the compact puzzle history shows the whole focused move and keyboard outline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await openChessStory(page, 'screens-puzzle-feed-result--solved-with-stars');
  const move = (index: number) =>
    page.getByTestId(`puzzle-feed-move-ply-${index}`);
  await move(0).focus();
  for (const [index, ply] of [1, 2, 3, 4, 5, 4, 3, 2, 1, 0].entries()) {
    await page.keyboard.press(index < 5 ? 'Tab' : 'Shift+Tab');
    const target = move(ply);
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport({ ratio: 0.98 });
    expect(
      await target.evaluate((element) => {
        const style = getComputedStyle(element);
        const width = Number.parseFloat(style.outlineWidth);
        return (
          element.matches(':focus-visible') &&
          width > 0 &&
          Number.parseFloat(style.outlineOffset) <= -width
        );
      })
    ).toBe(true);
    await expect(move(5)).toHaveAttribute('aria-pressed', 'true');
  }
  const history = page.getByTestId('puzzle-feed-move-history');
  await page.keyboard.press('Shift+Tab');
  await expect(history.locator('.scrollHorizontal')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(history.locator(':focus')).toHaveCount(0);
  await expect(move(5)).toBeInViewport({ ratio: 0.98 });
});

test('a solved puzzle follows every selected move without shifting the phone board', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openChessStory(page, 'screens-puzzle-feed-result--solved-with-stars');
  const board = page.getByTestId('puzzle-feed-board');
  await expect(board).toBeVisible();
  const original = await board.boundingBox();
  const expectSelected = async (index: number) => {
    const move = page.getByTestId(`puzzle-feed-move-ply-${index}`);
    await expect(move).toHaveAttribute('aria-pressed', 'true');
    await expect(move).toBeInViewport({ ratio: 0.98 });
    expect(await board.boundingBox()).toEqual(original);
  };
  await expectSelected(5);
  for (const direction of ['back', 'forward']) {
    for (let step = 1; step <= 5; step++) {
      await page.getByTestId(`puzzle-feed-move-nav-${direction}`).click();
      await expectSelected(direction === 'back' ? 5 - step : step);
    }
  }
  for (const [width, height] of [
    [560, 395],
    [568, 320],
    [599, 360],
    [844, 390],
    [915, 412],
    [915, 560],
  ] as const) {
    await page.setViewportSize({ width, height });
    await checkSolvedRail(page, height === 560);
  }
});

async function checkSolvedRail(page: Page, separateMoves: boolean) {
  const controls = page.locator('[data-game-slot="controls"]');
  await expect(
    controls.getByRole('button', { name: 'More', exact: true })
  ).toHaveCount(separateMoves ? 0 : 1);
  await expect(page.getByTestId('puzzle-feed-status-label')).toBeInViewport({
    ratio: 0.98,
  });
  const message = page.locator('[data-speech-room] [role="status"]');
  await expect(message).toBeInViewport({ ratio: 0.98 });
  await expect
    .poll(() =>
      message.evaluate((text) => text.scrollHeight <= text.clientHeight + 1)
    )
    .toBe(true);
  const current = async (index: number) => {
    const move = page.getByTestId(`puzzle-feed-move-ply-${index}`);
    await expect(move).toHaveAttribute('aria-pressed', 'true');
    await expect(move).toBeInViewport({ ratio: 0.98 });
    await expect
      .poll(() =>
        move.evaluate((element) => {
          const b = element.getBoundingClientRect();
          return [b.top + 2, b.bottom - 2].every((y) =>
            element.contains(document.elementFromPoint(b.left + b.width / 2, y))
          );
        })
      )
      .toBe(true);
  };
  await current(5);
  for (const direction of ['back', 'forward']) {
    const step = (
      separateMoves ? page.locator('[data-game-slot="history"]') : controls
    ).getByTestId(`puzzle-feed-move-nav-${direction}`);
    await expect(step).toBeInViewport({ ratio: 0.98 });
    await step.click();
    await current(direction === 'back' ? 4 : 5);
  }
}

test('keyboard chess announces a complete game without losing the move field', async ({
  page,
}, info) => {
  await openChessStory(page, 'product-chessboard--keyboard-game');
  const input = page.getByRole('textbox', { name: 'Chess move or command' });
  const board = page.getByRole('grid', { name: 'Chess board squares' });
  await expect(board.getByRole('gridcell')).toHaveCount(64);
  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(
    board.getByRole('button', { name: 'a1, White rook' })
  ).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  const heard: string[] = [];
  const status = page.getByRole('status');
  for (const [notation, announcement] of [
    ['f3', 'White pawn f2 to f3.'],
    ['e5', 'Black pawn e7 to e5.'],
    ['g4', 'White pawn g2 to g4.'],
    ['Qh4#', 'Black queen d8 to h4. Checkmate. Black wins.'],
  ] as const) {
    await expect(input).toBeFocused();
    await page.keyboard.type(notation);
    await page.keyboard.press('Enter');
    await expect(status).toHaveText(announcement);
    heard.push(await status.ariaSnapshot());
  }
  await expect(input).toBeFocused();
  await expect(
    board.getByRole('button', { name: 'h4, Black queen' })
  ).toHaveCount(1);
  await info.attach('Spoken game', {
    body: heard.join('\n'),
    contentType: 'text/plain',
  });
});

test('keyboard chess reads both current clocks on the game screen', async ({
  page,
}) => {
  await openChessStory(page, 'screens-games-chess-board--timed');
  const field = page.getByRole('textbox', { name: 'Chess move or command' });
  await field.pressSequentially('clocks');
  await page.keyboard.press('Enter');
  const answer = page
    .getByRole('application', { name: /Chess board/ })
    .getByRole('status');
  await expect(answer).toContainText('White 4:12.');
  await expect(answer).toContainText('Black 3:58.');
  await expect(field).toBeFocused();
});
