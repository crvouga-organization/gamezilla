import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import {
  capture,
  expectConnectedPairs,
  openBoard,
  openStory,
  touchPath,
} from '../numberlink-board/evidence';

test.use({ viewport: { width: 390, height: 844 } });

const STORY = 'screens-games-numberlink-catalog';

test.describe('Numberlink board symbols', () => {
  test.use({ hasTouch: true });
  test('storybook integration: Board symbols teaches the portal jump and preserves a Numberlink route on rotation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openStory(page, 'screens-games-numberlink-puzzle--double-jump');
    const board = page.getByTestId('numberlink-board');
    const cell = (index: number) =>
      page.getByTestId(`numberlink-board-cell-${index}`);
    const guide = page.getByRole('button', { name: 'Board symbols' });
    const dialog = page.getByRole('dialog', { name: 'Board symbols' });
    await expect(guide).toHaveAccessibleDescription(
      'Matching letters are portals.'
    );
    await expect(guide).toBeInViewport({ ratio: 1 });
    await expect(board).toBeInViewport({ ratio: 1 });
    const before = await board.boundingBox();
    await guide.press('Enter');
    await expect(dialog).toContainText(
      'Enter a lettered ring to jump to its twin.'
    );
    await expect(dialog).toContainText('Left and right edges connect.');
    await expect(dialog).not.toContainText('diamond');
    await page.keyboard.press('Escape');
    await expect(guide).toBeFocused();
    expect(await board.boundingBox()).toEqual(before);
    await expectConnectedPairs(page, 0);
    await cell(2).press('Enter');
    await page.keyboard.press('ArrowLeft');
    await expect(cell(10)).toBeFocused();
    await expect(cell(10)).toHaveAccessibleName(/Portal A to B1/);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    await expectConnectedPairs(page, 1);
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(board).toBeInViewport({ ratio: 1 });
    await expect(guide).toBeInViewport({ ratio: 1 });
    await guide.tap();
    await expect(dialog).toContainText(
      'Keyboard focus jumps there automatically.'
    );
    await page.keyboard.press('Escape');
    await expectConnectedPairs(page, 1);
    await expect(cell(7)).toHaveAccessibleName(/endpoint 1, connected/);
  });
});

for (const [story, detail] of [
  ['westbound', 'Enter and leave a gate in the direction its arrow points.'],
  ['three-diamonds', 'follow them in order from either end.'],
  ['two-lanes', 'They cross without joining.'],
  ['first-slant', 'Move in any of six directions.'],
  ['hourglass', 'Missing tiles are outside the puzzle.'],
] as const) {
  test(`storybook integration: Numberlink explains just the symbols for ${story}`, async ({
    page,
  }) => {
    await openStory(page, `screens-games-numberlink-puzzle--${story}`);
    await page.getByRole('button', { name: 'Board symbols' }).click();
    const guide = page.getByRole('dialog', { name: 'Board symbols' });
    await expect(guide).toContainText(detail);
    await expect(guide).not.toContainText('portals');
    await page.keyboard.press('Escape');
    await expectConnectedPairs(page, 0);
  });
}

test.describe('Numberlink gap redraw', () => {
  test.use({ hasTouch: true });

  test('storybook integration: cancel a keyboard redraw then fix the marked Numberlink gap by touch', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openStory(page, `${STORY}--check-gaps`);
    const dialog = page.getByRole('dialog', { name: 'Path check' });
    const cell = (index: number) =>
      dialog.getByTestId(`numberlink-board-cell-${index}`);
    const button = (name: string) =>
      dialog.getByRole('button', { name, exact: true });
    const redraw = button('Redraw path 1');
    await expect(cell(8)).toHaveAttribute('aria-current', 'true');
    await expect(redraw).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(cell(0)).toBeFocused();
    for (const key of [
      'Enter',
      'ArrowRight',
      'ArrowDown',
      'ArrowDown',
      'ArrowDown',
      'Enter',
    ])
      await page.keyboard.press(key);
    await expect(dialog.getByRole('status')).toContainText('2 gaps left');
    await expect(button('Use this path')).toHaveCount(0);
    await button('Cancel').tap();
    await expect(redraw).toBeFocused();
    await expect(cell(8)).toHaveAttribute('aria-current', 'true');
    await redraw.tap();
    await page.setViewportSize({ width: 568, height: 320 });
    const board = dialog.getByTestId('numberlink-board');
    await board.scrollIntoViewIfNeeded();
    await expect(board).toBeInViewport({ ratio: 1 });
    await touchPath(page, [0, 1, 5, 9, 8, 12, 13], dialog);
    await expect(dialog.getByRole('status')).toContainText(
      'Every space is filled'
    );
    await button('Use this path').tap();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('numberlink-board-cell-8')).toHaveAttribute(
      'aria-label',
      /path 1/
    );
    await expectConnectedPairs(page, 3);
    await expect(
      page.getByRole('status').filter({ hasText: 'Puzzle solved!' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Review paths' })
    ).toBeVisible();
  });
});

const ROUTES = [
  [0, 1, 2, 3],
  [4, 9, 14, 19, 24, 23, 22, 21, 20, 15, 10, 11, 12],
  [5, 6, 7, 8],
  [13, 18, 17, 16],
];

function routeKey(previous: number, current: number): string {
  const keys: Readonly<Record<number, string>> = {
    1: 'ArrowRight',
    [-1]: 'ArrowLeft',
    5: 'ArrowDown',
    [-5]: 'ArrowUp',
  };
  const key = keys[current - previous];
  if (key === undefined) throw new Error('Route cells must be neighbors');
  return key;
}

test.describe('Numberlink path practice', () => {
  test.use({ hasTouch: true });

  test('storybook integration: practice a saved Numberlink route by key and touch', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openStory(page, `${STORY}--review-paths`);
    const summary = page.getByTestId('game-result-close');
    if (await summary.isVisible()) await summary.click();
    await page.getByRole('button', { name: 'Review paths' }).click();
    const dialog = page.getByRole('dialog', { name: 'Your solution' });
    const button = (name: string) => dialog.getByRole('button', { name });
    const practice = button('Practice this path');
    await expect(practice).toBeDisabled();
    await button('Next path').click();
    await practice.click();
    const board = dialog.getByTestId('numberlink-board');
    await board.scrollIntoViewIfNeeded();
    await expect(board).toBeInViewport({ ratio: 1 });
    const origin = dialog.getByTestId('numberlink-board-cell-0');
    await expect(origin).toBeFocused();
    for (const key of [
      'Enter',
      'ArrowRight',
      'ArrowRight',
      'ArrowRight',
      'Enter',
    ])
      await page.keyboard.press(key);
    const status = dialog.getByRole('status');
    await expect(status).toContainText('Pair 1 complete');
    await button('Try again').tap();
    await expect(status).toContainText('Redraw pair 1');
    await expect(origin).toBeFocused();
    await button('Back to review').tap();
    await expect(practice).toBeFocused();
    await expect(status).toContainText('Path 1 of 4');
    await button('Next path').tap();
    await practice.tap();
    await expect(dialog.getByTestId('numberlink-board-cell-4')).toBeFocused();
    await page.setViewportSize({ width: 568, height: 320 });
    await board.scrollIntoViewIfNeeded();
    await expect(board).toBeInViewport({ ratio: 1 });
    const route = ROUTES[1];
    if (!route) throw new Error('Missing second practice path');
    await touchPath(page, route, dialog);
    await expect(status).toContainText('Pair 2 complete');
    await button('Back to review').tap();
    await expect(status).toContainText('Path 2 of 4');
    await dialog.getByTestId('numberlink-review-close').tap();
    await expect(dialog).toBeHidden();
    await expectConnectedPairs(page, ROUTES.length);
  });
});

test('storybook integration: play the Numberlink catalog from First threads', async ({
  page,
}, info) => {
  await openBoard(page, `${STORY}--first-threads`);
  await expect(
    page.getByText('First threads 9', { exact: true }).first()
  ).toBeVisible();
  await capture(page, info, 'numberlink-catalog-start');
  for (const [start, ...steps] of ROUTES) {
    await page.getByTestId(`numberlink-board-cell-${start}`).focus();
    await page.keyboard.press('Enter');
    let previous = start ?? 0;
    for (const step of steps) {
      await page.keyboard.press(routeKey(previous, step));
      previous = step;
    }
    await page.keyboard.press('Enter');
  }
  await expectConnectedPairs(page, ROUTES.length);
  await capture(page, info, 'numberlink-catalog-solved');
  await page.getByTestId('content-open-progress').click();
  await expect(page.getByTestId('puzzle-attempt-pack-place')).toHaveText(
    'Puzzle 9 of 32 in First threads'
  );
  await expect(page.getByTestId('content-next-puzzle')).toHaveText(
    'Next puzzle: First threads 10'
  );
  await capture(page, info, 'numberlink-catalog-pack');
});

for (const [story, name] of [
  ['marathon', 'numberlink-catalog-marathon'],
  ['marathon-solved', 'numberlink-catalog-marathon-solved'],
  ['open-fields-solved', 'numberlink-catalog-open-fields-solved'],
] as const)
  test(`storybook integration: Numberlink catalog ${story} fits a phone`, async ({
    page,
  }, info) => {
    await openBoard(page, `${STORY}--${story}`);
    const board = page.getByTestId('numberlink-board');
    await expect(board).toBeVisible();
    const box = await board.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(390);
    if (story.endsWith('solved'))
      await expect(
        page
          .locator(
            '[data-testid^="numberlink-board-cell-"][data-connected="true"]'
          )
          .first()
      ).toBeVisible();
    await capture(page, info, name);
  });

async function panToBottomRight(page: Page) {
  const viewport = await page
    .getByTestId('numberlink-board')
    .evaluate((board) => {
      const bounds = board.parentElement?.getBoundingClientRect();
      if (!bounds) throw new Error('Missing Numberlink viewport');
      return {
        x: bounds.left,
        y: bounds.top,
        width: bounds.width,
        height: bounds.height,
      };
    });
  const session = await page.context().newCDPSession(page);
  try {
    for (const horizontal of [true, true, true, false, false, false, false]) {
      for (let step = 0; step <= 8; step++) {
        const offset = 0.9 - 0.1 * step;
        const x = viewport.x + viewport.width * (horizontal ? offset : 0.5);
        const y = viewport.y + viewport.height * (horizontal ? 0.5 : offset);
        await session.send('Input.dispatchTouchEvent', {
          type: step === 0 ? 'touchStart' : 'touchMove',
          touchPoints: [{ x, y, id: 1 }],
        });
      }
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    }
  } finally {
    await session.detach();
  }
}

test.describe('Dense Numberlink boards', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('storybook integration: pan and tap dense Numberlink routes from either edge', async ({
    page,
  }) => {
    await openStory(
      page,
      'screens-games-numberlink-puzzle--dense-board-half-drawn'
    );
    const board = page.getByTestId('numberlink-board');
    const cell = (index: number) =>
      page.getByTestId(`numberlink-board-cell-${index}`);
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    await expectConnectedPairs(page, 10);
    await expect(board).toBeInViewport({ ratio: 1 });
    await button('Enlarge board to draw with taps').tap();
    for (const index of [180, 200, 220]) {
      await expect(cell(index)).toBeInViewport({ ratio: 1 });
      const rect = await cell(index).boundingBox();
      expect(rect?.height).toBeGreaterThanOrEqual(44);
      expect(rect?.width).toBeGreaterThanOrEqual(44);
    }
    for (const index of [200, 201, 202, 201]) await cell(index).tap();
    await expect(page.getByText('Pair 11 · B11')).toBeVisible();
    await button('Cancel path').tap();
    await expect(cell(201)).toHaveAccessibleName('B11: empty');
    await expect(cell(180)).toHaveAttribute('data-connected', 'true');
    await panToBottomRight(page);
    await expect(cell(399)).toBeInViewport({ ratio: 1 });
    await expectConnectedPairs(page, 10);
    for (const index of [399, 398, 397]) await cell(index).tap();
    await expect(page.getByText('Pair 20 · R20')).toBeVisible();
    await button('Finish path').tap();
    await expect(cell(397)).toHaveAccessibleName('R20: path 20, unfinished');
    await expect(cell(377)).toHaveAccessibleName('R19: empty');
    await button('Show whole board').tap();
    await expect(board).toBeInViewport({ ratio: 1 });
    await expect(board).toHaveAttribute('data-tracing', 'true');
    await expect(cell(397)).toHaveAccessibleName('R20: path 20, unfinished');
    await expectConnectedPairs(page, 10);
  });
});

test.describe('Numberlink enlarged path overview', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('storybook integration: a paused Numberlink path stays editable across rotation', async ({
    page,
  }) => {
    await openStory(
      page,
      'screens-games-numberlink-puzzle--dense-board-half-drawn'
    );
    const board = page.getByTestId('numberlink-board');
    const cell = (index: number) =>
      page.getByTestId(`numberlink-board-cell-${index}`);
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    await expect(board).toHaveAccessibleDescription(/Drag to trace/);
    await button('Enlarge board to draw with taps').tap();
    await expect(board).toHaveAccessibleDescription(
      /Tap a number to start.*Swipe to pan/
    );
    await cell(200).tap();
    await cell(201).tap();
    await button('Show whole board').tap();
    await expect(board).toHaveAccessibleDescription(/Path paused/);
    await expect(page.getByText('Pair 11 paused at B11')).toBeInViewport({
      ratio: 1,
    });
    await expect(board).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(board).toBeInViewport({ ratio: 1 });
    await expect(button('Resume path')).toBeInViewport({ ratio: 1 });
    await cell(398).tap();
    await expect(page.getByText('Pair 11 · B11')).toBeVisible();
    await expect(cell(201)).toBeInViewport({ ratio: 1 });
    await cell(202).tap();
    await button('Show whole board').tap();
    await button('Resume path').tap();
    await expect(page.getByText('Pair 11 · C11')).toBeVisible();
    await button('Finish path').tap();
    await expect(cell(202)).toHaveAccessibleName('C11: path 11, unfinished');
    await expect(cell(398)).toHaveAccessibleName('S20: empty');
    await button('Show whole board').tap();
    await expect(board).toHaveAccessibleDescription(/Drag to trace/);
    await expect(board).toHaveAttribute('data-tracing', 'true');
  });
});
