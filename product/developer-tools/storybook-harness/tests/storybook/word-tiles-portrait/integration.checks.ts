import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { observeInput, openStory } from '../word-tiles/evidence';
import { playWord } from '../word-tiles/native-input';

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
