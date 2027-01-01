import type { Locator } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { capture, counts, openSokoban } from '../sokoban-overhaul/evidence';

test.use({ viewport: { width: 390, height: 844 } });

test('storybook integration: an unreadable Sokoban board returns directly to its pack after rotation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await openSokoban(page, 'puzzle--unreadable');
  const notice = page.getByTestId('sokoban-unreadable');
  const overview = notice.getByRole('button', { name: 'Pack overview' });
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(overview).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(overview).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'More puzzles' })).toHaveCount(
    0
  );
  await overview.click();
  await expect(page.getByTestId('story-way-on-opened')).toHaveText(
    'Pack overview'
  );
});

async function swipeFrom(source: Locator, dx: number, dy: number) {
  const page = source.page();
  const box = await source.boundingBox();
  if (!box) throw new Error('Swipe origin is hidden');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const input = await page.context().newCDPSession(page);
  try {
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y, id: 1 }],
    });
    for (const factor of [0.5, 1]) {
      await input.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + factor * dx, y: y + factor * dy, id: 1 }],
      });
    }
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } finally {
    await input.detach();
  }
}

test('storybook integration: Sokoban keyboard practice returns to the selected push without changing the solve', async ({
  page,
}) => {
  await openSokoban(page, 'puzzle--shorter-walk');
  const opener = page.getByRole('button', { name: 'Review moves' });
  await opener.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Your solution' });
  const button = (name: string) => dialog.getByRole('button', { name });
  const launch = button('Practice this push');
  await button('Show push 3').press('Enter');
  await launch.press('Enter');
  const board = dialog.getByTestId('sokoban-practice-board');
  const status = dialog.getByTestId('sokoban-practice-status');
  await expect(board).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(status).toContainText('Moves 1');
  await button('Reset push').press('Enter');
  await expect(board).toBeFocused();
  await expect(status).toContainText('Moves 0');
  for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowRight'])
    await page.keyboard.press(key);
  await expect(status).toContainText('Shortest route!');
  await expect(button('Try again')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(board).toBeFocused();
  await expect(status).toContainText('Moves 0');
  await button('Back to review').press('Enter');
  await expect(launch).toBeFocused();
  await expect(launch).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByTestId('sokoban-review-move')).toContainText(
    'Move 8 of 9 · Pushes 3 of 4'
  );
  await page.keyboard.press('Enter');
  await expect(board).toBeFocused();
  await expect(status).toContainText('Moves 0');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await counts(page, 9, 4);
});

test.describe('Sokoban saved solution', () => {
  test.use({ hasTouch: true });

  test('storybook integration: a Sokoban push can be practiced by touch after rotating a short phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openSokoban(page, 'puzzle--shorter-walk');
    await page.getByRole('button', { name: 'Review moves' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Your solution' });
    const button = (name: string) => dialog.getByRole('button', { name });
    const preview = dialog.getByTestId('sokoban-preview');
    const practice = button('Practice this push');
    await expect(practice).toHaveCount(0);
    await button('Show push 3').tap();
    await expect(preview).toBeInViewport({ ratio: 1 });
    expect((await preview.boundingBox())?.height).toBeGreaterThanOrEqual(120);
    await expect(practice).toBeInViewport({ ratio: 1 });
    await practice.tap();
    const board = dialog.getByTestId('sokoban-practice-board');
    const status = dialog.getByTestId('sokoban-practice-status');
    const floor = (cell: string) =>
      board.getByRole('img', { name: `${cell}: floor`, exact: true });
    await expect(board).toBeInViewport({ ratio: 1 });
    for (const distance of [145, 58, 145]) {
      await swipeFrom(floor('D2'), 0, distance);
      await expect(status).toContainText('Moves 1');
      await button('Reset push').tap();
      await expect(status).toContainText('Moves 0');
    }
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(board).toBeInViewport({ ratio: 1 });
    expect((await board.boundingBox())?.height).toBeGreaterThanOrEqual(170);
    await expect(status).toBeInViewport({ ratio: 1 });
    await expect(button('Reset push')).toBeInViewport({ ratio: 1 });
    await expect(button('Back to review')).toBeInViewport({ ratio: 1 });
    expect((await button('Reset push').boundingBox())?.x).toBeGreaterThan(
      await board.evaluate((grid) => grid.getBoundingClientRect().right)
    );
    await swipeFrom(floor('D2'), -58, 0);
    await swipeFrom(floor('D2'), -58, 0);
    await swipeFrom(floor('D5'), 0, -58);
    await swipeFrom(floor('D2'), 58, 0);
    await expect(status).toContainText(
      'Shortest route! Down from 6 moves to 4.'
    );
    await expect(button('Try again')).toBeInViewport({ ratio: 1 });
    await button('Back to review').tap();
    await expect(dialog.getByTestId('sokoban-review-move')).toContainText(
      'Move 8 of 9 · Pushes 3 of 4'
    );
    await expect(preview).toBeInViewport({ ratio: 1 });
    await swipeFrom(dialog.getByText('Your solution', { exact: true }), 0, 180);
    await expect(dialog).toBeHidden();
    await counts(page, 9, 4);
  });
});

test('storybook integration: play Sokoban catalog from Receiving dock', async ({
  page,
}, info) => {
  await openSokoban(page, 'catalog--first-warehouse');
  const board = page.getByTestId('sokoban-board');
  await expect(board).toBeVisible();
  await expect(
    page.getByText('Dock 01', { exact: true }).first()
  ).toBeVisible();
  await counts(page, 0, 0);
  await capture(page, info, 'sokoban-catalog-start');

  for (const key of [
    'ArrowUp',
    'ArrowLeft',
    'ArrowUp',
    'ArrowRight',
    'ArrowRight',
  ])
    await board.press(key);
  await counts(page, 5, 3);
  await expect(page.getByTestId('sokoban-solved')).toHaveText(
    'All crates are on goals'
  );
  await capture(page, info, 'sokoban-catalog-solved');

  await page.getByTestId('content-open-progress').click();
  await expect(page.getByTestId('puzzle-attempt-pack-place')).toHaveText(
    'Puzzle 1 of 64 in Receiving dock'
  );
  await expect(page.getByTestId('content-next-puzzle')).toHaveText(
    'Next puzzle: Dock 02'
  );
  await capture(page, info, 'sokoban-catalog-pack');
});
