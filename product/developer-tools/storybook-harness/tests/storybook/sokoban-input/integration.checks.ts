import type { CDPSession, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { failureRecording } from '../../../storybook/recording';
import {
  accessibility,
  capture,
  counts,
  openSokoban,
} from '../sokoban-overhaul/evidence';

const viewport = { width: 390, height: 844 };
test.use({
  hasTouch: true,
  viewport,
  video: { mode: failureRecording, size: viewport },
});

test('storybook integration: Sokoban editor corrects a missing worker', async ({
  page,
}, info) => {
  await openSokoban(page, 'editor--edit-and-correct');
  await expect(page.getByTestId('sokoban-ready')).toBeVisible();
  await expect(page.getByTestId('sokoban-square-B3')).toHaveAttribute(
    'data-identity',
    'three'
  );
  await capture(page, info, 'editor-corrected');
  await accessibility(page, info);
});

async function tileCenter(page: Page, name: string) {
  const tile = page
    .getByTestId('sokoban-board')
    .getByRole('img', { name, exact: true });
  const box = await tile.boundingBox();
  if (!box) throw new Error(`Missing tile: ${name}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('storybook integration: Sokoban touch swipe and cancellation preserve one-step steering', async ({
  page,
}, info) => {
  await openSokoban(page, 'puzzle--fresh');
  const start = await tileCenter(page, 'D4: floor');
  const touch = await page.context().newCDPSession(page);
  try {
    await dispatchTouchSwipe(touch, 1, start, { ...start, x: start.x + 60 });
    await counts(page, 1, 1);
    await capture(page, info, 'touch-push');
    const crate = await tileCenter(page, 'D4: floor, crate');
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ ...crate, id: 2 }],
    });
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    });
    await counts(page, 1, 1);
    const worker = await tileCenter(page, 'C4: floor, worker');
    await dispatchTouchSwipe(touch, 3, worker, { ...worker, x: worker.x - 60 });
    await counts(page, 2, 1);
    await capture(page, info, 'after-touch-cancel');
  } finally {
    await touch.detach();
  }
});

test('storybook integration: Sokoban dragging the crate back walks around it and pushes', async ({
  page,
}) => {
  await openSokoban(page, 'puzzle--fresh');
  const board = page.getByTestId('sokoban-board');
  await board.press('ArrowRight');
  await counts(page, 1, 1);
  const crate = await tileCenter(page, 'D4: floor, crate');
  const worker = await tileCenter(page, 'C4: floor, worker');
  const touch = await page.context().newCDPSession(page);
  try {
    await dispatchTouchSwipe(touch, 1, crate, worker);
    await counts(page, 6, 2);
    await expect(
      board.getByRole('img', { name: 'C4: floor, crate' })
    ).toBeVisible();
    await expect(
      board.getByRole('img', { name: 'D4: floor, worker' })
    ).toBeVisible();
  } finally {
    await touch.detach();
  }
});

test('storybook integration: Sokoban mouse taps and captured outside release', async ({
  page,
}, info) => {
  await openSokoban(page, 'puzzle--fresh');
  const board = page.getByTestId('sokoban-board');
  await board.getByRole('button', { name: /Push C4/ }).click();
  await counts(page, 1, 1);
  const box = await board.boundingBox();
  if (!box) throw new Error('Sokoban board is missing');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 48, box.y + box.height / 2);
  await page.mouse.up();
  await counts(page, 2, 2);
  await capture(page, info, 'mouse-push');
  await page.mouse.move(box.x + 48, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(0, box.y + box.height / 2);
  await page.mouse.up();
  await counts(page, 3, 2);
  await capture(page, info, 'outside-release');
});

test('storybook integration: Sokoban static preview preserves native touch scrolling and tab order', async ({
  page,
}, info) => {
  await openSokoban(page, 'preview--default');
  const board = page.locator('[data-component="TileBoard"]');
  await expect(board).toHaveAttribute('tabindex', '-1');
  await expect(board).toHaveAttribute('data-interactive', 'false');
  await expect(board).toHaveCSS('touch-action', 'auto');
  await page.keyboard.press('Tab');
  await expect(board).not.toBeFocused();
  await capture(page, info, 'static-preview');
});

test('storybook integration: Sokoban queued input limit is explicit', async ({
  page,
}, info) => {
  await openSokoban(page, 'puzzle--disabled');
  const board = page.getByTestId('sokoban-board');
  for (const key of [
    'ArrowRight',
    'ArrowRight',
    'ArrowLeft',
    'ArrowLeft',
    'ArrowRight',
  ])
    await board.press(key);
  await counts(page, 0, 0);
  await expect(page.getByTestId('sokoban-saving')).toHaveText(
    'Not added: four moves waiting.'
  );
  await capture(page, info, 'queue-full');
});

test('storybook integration: small boards keep native pinch zoom and accept routes and pushes', async ({
  page,
}) => {
  await openSokoban(page, 'puzzle--fresh');
  const board = page.getByTestId('sokoban-board');
  await expect(board).toHaveCSS('touch-action', 'pinch-zoom');
  await expect(board.locator('[data-target="actor"]')).toHaveCount(0);
  await board.getByRole('img', { name: /B4:.*worker/ }).tap();
  await counts(page, 0, 0);
  const crate = board.getByRole('button', { name: /Push [CD]4/ });
  expect((await crate.boundingBox())?.width).toBeGreaterThanOrEqual(44);
  await crate.tap();
  await counts(page, 1, 1);
  await crate.tap();
  await counts(page, 2, 2);
  await page.getByRole('button', { name: 'Restart', exact: true }).tap();
  await board.getByRole('img', { name: 'E5: floor' }).tap();
  await counts(page, 4, 0);
});

test('storybook integration: co-op robot seats and shared undo live on the same board', async ({
  page,
}) => {
  await openSokoban(page, 'relay--together');
  const board = page.getByTestId('relay-board');
  await expect(page.getByText('You · Mover 1')).toBeVisible();
  await expect(board.locator('[data-target="actor"]')).toHaveCount(0);
  await board.getByRole('button', { name: 'C2 Floor' }).tap();
  await board.getByRole('button', { name: 'D2 Floor Crate' }).tap();
  await page.getByRole('button', { name: 'Switch mover' }).tap();
  await expect(page.getByText('You · Mover 2')).toBeVisible();
  await expect(page.getByText(/2 moves/)).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).tap();
  await expect(page.getByText(/1 move ·/)).toBeVisible();
});

async function dispatchTouchSwipe(
  touch: CDPSession,
  id: number,
  from: { x: number; y: number },
  to: { x: number; y: number }
) {
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from.x, y: from.y, id }],
  });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: to.x, y: to.y, id }],
  });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

test('storybook integration: Sokoban accepts touch swipes in the white space above and below the board without moving it', async ({
  page,
}, info) => {
  await openSokoban(page, 'puzzle--fresh');
  const board = page.getByTestId('sokoban-board');
  const region = page.locator('[data-game-board]');
  const stageInfo = page.locator('[data-game-information]');
  const controls = page.locator('[data-game-slot="controls"]');
  await expect(region).toHaveCSS('touch-action', 'pinch-zoom');
  await expect(stageInfo).toHaveCSS('touch-action', 'pinch-zoom');
  const boardBox = await board.boundingBox();
  const regionBox = await region.boundingBox();
  const infoBox = await stageInfo.boundingBox();
  const controlsBox = await controls.boundingBox();
  if (!boardBox || !regionBox || !infoBox || !controlsBox)
    throw new Error('Sokoban stage geometry is missing');
  const belowY = Math.round((boardBox.y + boardBox.height + controlsBox.y) / 2);
  const aboveInRegionY = Math.round((regionBox.y + boardBox.y) / 2);
  const aboveInInfoY = Math.round(infoBox.y + infoBox.height / 2);
  expect(belowY).toBeGreaterThan(boardBox.y + boardBox.height + 4);
  expect(aboveInRegionY).toBeLessThan(boardBox.y - 4);
  expect(infoBox.height).toBeGreaterThan(8);
  const x = Math.round(boardBox.x + boardBox.width / 2);
  const touch = await page.context().newCDPSession(page);
  try {
    await dispatchTouchSwipe(
      touch,
      1,
      { x, y: belowY },
      { x: x + 60, y: belowY }
    );
    await counts(page, 1, 1);
    await dispatchTouchSwipe(
      touch,
      2,
      { x, y: aboveInInfoY },
      { x: x - 60, y: aboveInInfoY }
    );
    await counts(page, 2, 1);
    await dispatchTouchSwipe(
      touch,
      3,
      { x, y: aboveInRegionY },
      { x, y: aboveInRegionY - 60 }
    );
    await counts(page, 3, 1);
    await dispatchTouchSwipe(touch, 4, { x, y: belowY }, { x, y: belowY });
    await counts(page, 3, 1);
    expect(await board.boundingBox()).toEqual(boardBox);
    await capture(page, info, 'whitespace-swipes');
  } finally {
    await touch.detach();
  }
});
