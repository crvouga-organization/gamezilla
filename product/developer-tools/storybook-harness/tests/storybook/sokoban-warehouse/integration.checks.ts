import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { openSokoban } from '../sokoban-overhaul/evidence';
import { inspectWarehouse } from './inspect-warehouse';

const viewport = { width: 390, height: 844 };
test.use({
  viewport,
  hasTouch: true,
  video: { mode: 'retain-on-failure', size: viewport },
  trace: 'retain-on-failure',
});

test('storybook integration: zoom around the Sokoban worker and make one push after rotation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await openSokoban(page, 'puzzle--maximum-board');
  const board = page.getByTestId('sokoban-board');
  const zoom = page.getByRole('button', { name: 'Zoom in on worker' });
  const fit = page.getByRole('button', { name: 'Fit warehouse to screen' });
  const moves = page.getByTestId('sokoban-counts');
  await expect(zoom).toBeInViewport({ ratio: 1 });
  await expect(board).toBeInViewport({ ratio: 1 });
  await expect(zoom).toHaveCSS('width', '44px');
  await expect(zoom).toHaveCSS('height', '44px');
  await zoom.tap();
  await expect(board.getByRole('img')).toHaveCount(36);
  await expect(fit).toBeInViewport({ ratio: 1 });
  await expect(moves).toHaveAttribute('data-moves', '0');
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(board).toBeInViewport({ ratio: 1 });
  await expect(fit).toBeInViewport({ ratio: 1 });
  await fit.press('Enter');
  await expect(zoom).toBeFocused();
  await expect(board.getByRole('img')).toHaveCount(400);
  await zoom.press('Space');
  await expect(board.getByRole('img')).toHaveCount(36);
  await expect(moves).toHaveAttribute('data-moves', '0');
  await page.getByRole('button', { name: /^Push C2/ }).tap();
  await expect(moves).toHaveAttribute('data-moves', '1');
  await expect(moves).toHaveAttribute('data-pushes', '1');
  await fit.tap();
  await expect(board.getByRole('img')).toHaveCount(400);
  await expect(moves).toHaveAttribute('data-pushes', '1');
});

// regression: sokoban-motion-global-in-view-mode
test('storybook integration: Sokoban cancelled touch, swipe and undo', async ({
  page,
}, info) => {
  await inspectWarehouse(page, info, 'touch');
});

test('storybook integration: Sokoban keeps both edges of a wide draft reachable through rotation', async ({
  page,
}) => {
  await openSokoban(page, 'relay--double-hull');
  const first = page.getByTestId('relay-cell-0');
  const last = page.getByTestId('relay-cell-14');
  const previous = page.getByRole('button', { name: 'Show previous columns' });
  const next = page.getByRole('button', { name: 'Show next columns' });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Columns C–O')).toBeVisible();
  await expect(page.getByTestId('relay-cell-1')).not.toBeInViewport();
  await expect(page.getByTestId('relay-cell-2')).toBeInViewport({ ratio: 1 });
  const letter = page.getByText('O', { exact: true });
  await expect(letter).toBeInViewport({ ratio: 1 });
  const axis = await letter.evaluate((element) => ({
    size: Number.parseFloat(getComputedStyle(element).fontSize),
    bottom: element.getBoundingClientRect().bottom,
  }));
  expect(axis.size).toBeGreaterThanOrEqual(12);
  expect(axis.bottom).toBeLessThanOrEqual(
    await last.evaluate((element) => element.getBoundingClientRect().top)
  );
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('End');
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 320, height: 454 });
  await expect(last).toBeInViewport({ ratio: 1 });
  await previous.tap();
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(previous).toBeDisabled();
  await expect(page.getByText(/^Columns A–/)).toBeVisible();
  await page.getByTestId('relay-tool-floor').tap();
  await next.tap();
  await expect(next).toBeDisabled();
  await expect(page.getByText(/^Columns .–O$/)).toBeVisible();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Undo edit' })).toBeDisabled();
  await last.tap();
  await expect(last).toHaveAccessibleName('O1 Floor');
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(next).toHaveCount(0);
  await expect(previous).toHaveCount(0);
  await expect(last).toHaveAccessibleName('O1 Floor');
  await page.getByRole('button', { name: 'Undo edit' }).tap();
  await expect(last).toHaveAccessibleName('O1 Wall');
});

test('storybook integration: co-op workshop ignores interrupted touches and paints once per tap', async ({
  page,
}) => {
  await openSokoban(page, 'relay--together');
  await page.getByTestId('room-puzzles').tap();
  await page.getByText('Edit a copy').tap();
  const draft = page.getByTestId('relay-draft');
  await interruptDraftTouches(page);
  await expect(page.getByRole('button', { name: 'Undo edit' })).toBeDisabled();
  const cell = page.getByTestId('relay-cell-8');
  await cell.tap();
  await expect(page.getByText('Place both robots.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo edit' }).tap();
  await expect(
    page.getByRole('button', { name: 'Save and play' })
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Save and play' }).tap();
  await expect(page.getByText('Custom puzzle')).toBeVisible();
  await expect(draft).toHaveCount(0);
  await page.getByRole('button', { name: 'C2 Floor' }).tap();
  await page.getByRole('button', { name: 'D2 Floor Crate' }).tap();
  await expect(page.getByText(/2 moves/)).toBeVisible();
  await page.getByRole('button', { name: 'Restart', exact: true }).tap();
  await page.getByRole('button', { name: 'Restart puzzle' }).tap();
  await expect(page.getByText(/0 moves/)).toBeVisible();
  await page.getByTestId('room-puzzles').tap();
  await page.getByRole('button', { name: 'Leave seat' }).tap();
  await expect(
    page.getByRole('button', { name: 'Take robot 1' })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch mover' })).toHaveCount(
    0
  );
});

test('storybook integration: Sokoban protects a changed room draft on every sheet exit', async ({
  page,
}) => {
  await openSokoban(page, 'relay--together');
  const edit = async () => {
    await page.getByTestId('room-puzzles').tap();
    await page.getByRole('button', { name: 'Edit a copy' }).tap();
  };
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const cell = page.getByTestId('relay-cell-12');
  const keep = async () => {
    await expect(page.getByText('Discard your edits?')).toBeVisible();
    await button('Keep editing').tap();
    await expect(cell).toHaveAccessibleName('F2 Wall');
    await expect(button('Undo edit')).toBeEnabled();
  };
  await edit();
  await expect(cell).toHaveAccessibleName('F2 Goal');
  await cell.tap();
  await button('Cancel').tap();
  await keep();
  await button('Close').tap();
  await keep();
  await page.touchscreen.tap(7, 7);
  await keep();
  await page.keyboard.press('Escape');
  await keep();
  await button('Close').tap();
  await button('Discard edits').tap();
  await expect(cell).toBeHidden();
  await edit();
  await expect(cell).toHaveAccessibleName('F2 Goal');
  await button('Close').tap();
  await expect(cell).toBeHidden();
  await expect(button('Keep editing')).toHaveCount(0);
});

test('storybook integration: both Sokoban players keep a checkpoint until restart is confirmed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openSokoban(page, 'relay--taking-turns');
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const rooms = page.getByTestId('room-puzzles');
  const restart = button('Restart');
  const undo = button('Undo');
  const one = page.getByText(/delivered · 1 move ·/);
  const two = page.getByText(/delivered · 2 moves ·/);
  await expect(one).toHaveCount(2);
  await rooms.first().tap();
  await button('Set checkpoint').tap();
  await page.getByTestId('relay-board').nth(1).press('ArrowRight');
  await expect(two).toHaveCount(2);
  await restart.first().tap();
  await expect(page.getByText('Restart for everyone?')).toBeVisible();
  await expect(
    page.getByText(/both movers.*history.*checkpoint/i)
  ).toBeVisible();
  await button('Keep playing').tap();
  await expect(two).toHaveCount(2);
  for (const seat of [0, 1]) await expect(undo.nth(seat)).toBeEnabled();
  await rooms.nth(1).tap();
  await button('Restore checkpoint').tap();
  await expect(one).toHaveCount(2);
  await restart.nth(1).tap();
  await button('Restart puzzle').tap();
  await expect(page.getByText(/delivered · 0 moves ·/)).toHaveCount(2);
  for (const seat of [0, 1]) {
    await expect(undo.nth(seat)).toBeDisabled();
    await expect(restart.nth(seat)).toBeDisabled();
    await rooms.nth(seat).tap();
    await expect(button('Restore checkpoint')).toBeDisabled();
    await button('Close').tap();
  }
});

test('storybook integration: read-only co-op cannot claim robots or edit the live board', async ({
  page,
}) => {
  await openSokoban(page, 'relay--together&args=disabled:true');
  await expect(page.getByText('Watching')).toBeVisible();
  const board = page.getByTestId('relay-board');
  await expect(board).toHaveAttribute('aria-disabled', 'true');
  await board.tap({ force: true });
  await page.keyboard.press('ArrowRight');
  await expect(board.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch mover' })).toHaveCount(
    0
  );
  await expect(page.getByText(/0 moves/)).toBeVisible();
});

async function interruptDraftTouches(page: Page) {
  const draft = page.getByTestId('relay-draft');
  const box = await draft.boundingBox();
  if (!box) throw new Error('Missing draft');
  const touch = await page.context().newCDPSession(page);
  const finger = (id: number, x: number) => ({
    id,
    x: box.x + x * box.width,
    y: box.y + box.height * 0.4,
  });
  try {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [finger(1, 0.4), finger(2, 0.6)],
    });

    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [finger(1, 0.35)],
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [finger(1, 0.7)],
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    });
  } finally {
    await touch.detach();
  }
}
