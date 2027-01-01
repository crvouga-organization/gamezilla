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
