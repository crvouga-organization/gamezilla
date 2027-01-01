import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { observeInput, openStory } from '../word-tiles/evidence';
import { checkDrawReplies, playWord } from '../word-tiles/native-input';

test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });
test.beforeEach(async ({ page }) => observeInput(page));

async function checkTurn(page: Page) {
  const board = page.getByRole('region', { name: 'Scrollable word board' });
  await expect(board).toBeInViewport({ ratio: 0.99 });
  const turn = page.getByTestId('game-session-status');
  await expect(turn).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByTestId('game-session-board-rack')).toBeInViewport({
    ratio: 0.99,
  });
  for (const id of ['board-more', 'offer', 'resign']) {
    const button = page.getByTestId('game-session-' + id);
    await expect(button).toBeInViewport({ ratio: 0.99 });
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await button.tap({ trial: true });
  }
  await expect(page.getByTestId('game-session-seat-near')).toBeInViewport({
    ratio: 0.99,
  });
  const rack = await page.getByTestId('game-session-board-rack').boundingBox();
  const moves = await page
    .locator('[data-panel-id="word-moves"]')
    .boundingBox();
  const actions = await page
    .locator('[data-game-slot="controls"]')
    .boundingBox();
  if (!rack || !moves || !actions) throw new Error('Missing turn controls');
  expect(rack.y + rack.height).toBeLessThanOrEqual(moves.y + 1);
  expect(
    moves.y + moves.height <= actions.y + 1 ||
      moves.x + moves.width <= actions.x + 1
  ).toBe(true);
}

test('storybook integration: Word Tiles keeps the turn, board, rack and match controls together while placing a word', async ({
  page,
}) => {
  await openStory(page, 'two-player-match');
  await checkTurn(page);
  const board = page.getByRole('region', { name: 'Scrollable word board' });
  const before = await board.boundingBox();
  expect(before?.height).toBeGreaterThanOrEqual(308);
  await playWord(page, 'touch', async () => {
    await checkTurn(page);
    await expect(page.getByTestId('game-session-board-status')).toBeInViewport({
      ratio: 0.99,
    });
    expect(await board.boundingBox()).toEqual(before);
  });
  await checkTurn(page);
});

test('storybook integration: Word Tiles phone exchange keeps the selected tiles and both sets of controls reachable', async ({
  page,
}) => {
  await openStory(page, 'choosing-tiles-to-exchange');
  const action = (id: string) => page.getByTestId('game-session-board-' + id);
  const confirm = action('exchange-confirm');
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [320, 454],
  ] as const) {
    await page.setViewportSize({ width, height });
    await checkTurn(page);
    await expect(confirm).toHaveAccessibleName('Exchange 2 tiles');
    await expect(confirm).toBeInViewport({ ratio: 0.99 });
    await confirm.tap({ trial: true });
  }
  await action('rack-77').tap();
  await expect(confirm).toHaveAccessibleName('Exchange 1 tile');
  await action('exchange-cancel').press('Enter');
  await expect(action('submit')).toBeInViewport({ ratio: 0.99 });
  await checkTurn(page);
});

test('storybook integration: Word Tiles keeps a draw open during a draft and clears it after a scored move on a phone', async ({
  page,
}) => {
  await openStory(page, 'playing-through-a-draw-offer', 'board-states');
  const board = page.getByRole('region', { name: 'Scrollable word board' });
  const center = page.getByTestId('game-session-board-cell-h8');
  const offer = page.getByTestId('game-session-draw-offer');
  const submit = page.getByTestId('game-session-board-submit');
  for (const [width, height, minimum] of [
    [320, 454, 120],
    [360, 640, 308],
    [320, 568, 240],
  ] as const) {
    await page.setViewportSize({ width, height });
    await checkDrawReplies(page);
    await expect(page.getByTestId('game-session-board-rack')).toBeInViewport({
      ratio: 0.99,
    });
    await expect(submit).toBeInViewport({ ratio: 0.99 });
    expect((await board.boundingBox())?.height).toBeGreaterThanOrEqual(minimum);
    expect((await center.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    expect((await center.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  const before = await board.boundingBox();
  await playWord(page, 'touch', async () => {
    await expect(page.getByTestId('game-session-board-status')).toBeInViewport({
      ratio: 0.99,
    });
    await expect(offer).toBeInViewport({ ratio: 0.99 });
    await expect(submit).toBeInViewport({ ratio: 0.99 });
    expect(await board.boundingBox()).toEqual(before);
  });
  await expect(offer).toBeHidden();
  await expect(page.getByRole('button', { name: 'Accept draw' })).toBeHidden();
  await checkTurn(page);
});

async function findSquare(page: Page, square: string) {
  const action = (id: string) => page.getByTestId('game-session-board-' + id);
  const region = page.getByRole('region', { name: 'Scrollable word board' });
  const zoom = page.getByRole('button', { name: 'Show whole board' });
  const previous = await region.boundingBox();
  const target = action('cell-' + square);
  await expect(zoom).toBeInViewport({ ratio: 1 });
  await zoom.tap();
  await expect(region).toHaveAttribute('data-enlarged', 'false');
  await expect(action('square-details')).toContainText('Tap to zoom');
  await expect(action('cell-a1')).toBeInViewport({ ratio: 1 });
  await expect(action('cell-o15')).toBeInViewport({ ratio: 1 });
  await expect(target).toHaveAccessibleName(/Zoom/);
  await target.tap();
  await expect(region).toHaveAttribute('data-enlarged', 'true');
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect(target).toHaveAttribute('data-state', 'empty');
  await expect(action('square-details')).toContainText(square);
  expect(await region.boundingBox()).toEqual(previous);
  const box = await target.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await target.tap({ trial: true });
  return target;
}

test('storybook integration: Word Tiles phone overview locates opposite corners without spending a tile or a blank', async ({
  page,
}) => {
  await openStory(page, 'two-player-match');
  const action = (id: string) => page.getByTestId('game-session-board-' + id);
  await action('rack-11').tap();
  const top = await findSquare(page, 'a1');
  await expect(action('rack-11')).toHaveAttribute('aria-pressed', 'true');
  await top.tap();
  await expect(top).toHaveAttribute('data-state', 'tentative');
  await expect(action('status')).toContainText('Cover the centre star.');
  const tile = await top.boundingBox();
  await action('zoom').tap();
  await page.getByRole('button', { name: 'Enlarge board' }).press('Enter');
  await expect.poll(() => top.boundingBox()).toEqual(tile);
  await action('rack-98').tap();
  const edge = await findSquare(page, 'o15');
  await expect(action('rack-98')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toBeHidden();
  await edge.tap();
  await action('blank-A').tap();
  await expect(edge).toHaveAccessibleName(
    /A 0, o15, your tentative blank as A/
  );
  await expect(top).toHaveAttribute('data-state', 'tentative');
  await expect(edge).toHaveAttribute('data-state', 'tentative');
  await checkTurn(page);
});

test('storybook integration: the Word Tiles overview stays clear of the rack when the phone heading returns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 721 });
  await openStory(page, 'opening');
  const board = page.getByRole('region', { name: 'Scrollable word board' });
  const zoom = page.getByRole('button', { name: 'Show whole board' });
  const rack = page.getByTestId('game-session-board-rack');
  for (const [width, height] of [
    [375, 721],
    [390, 844],
    [320, 740],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await checkTurn(page);
    await expect(zoom).toBeInViewport({ ratio: 1 });
    await zoom.tap({ trial: true });
    const view = await board.boundingBox();
    const control = await zoom.boundingBox();
    const tiles = await rack.boundingBox();
    if (!view || !control || !tiles) throw new Error('Missing board geometry');
    expect(view.height).toBeGreaterThanOrEqual(308);
    expect(control.y).toBeGreaterThanOrEqual(view.y + view.height);
    expect(control.y + control.height).toBeLessThanOrEqual(tiles.y);
  }
});
