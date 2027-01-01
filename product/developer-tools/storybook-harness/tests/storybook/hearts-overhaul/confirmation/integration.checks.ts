import type { Locator } from '@playwright/test';
import { expect, test } from '../../../../storybook/browser-test';
import { openHearts } from '../evidence';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function checkPlayButton(play: Locator) {
  await expect(play).toBeInViewport({ ratio: 1 });
  await expect(play).toBeEnabled();
  await play.tap({ trial: true });
  const details = await play.evaluate((button) => {
    const box = button.getBoundingClientRect();
    const text = document.createRange();
    text.selectNodeContents(button);
    const words = text.getBoundingClientRect();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const reaches = (dx: number, dy: number) =>
      button.contains(document.elementFromPoint(x + dx, y + dy));
    return {
      target: Math.min(box.width, box.height),
      clear:
        reaches(0, -21) && reaches(0, 21) && reaches(-21, 0) && reaches(21, 0),
      visible:
        words.left >= box.left &&
        words.top >= box.top &&
        words.right <= box.right &&
        words.bottom <= box.bottom,
    };
  });
  expect(details.target).toBeGreaterThanOrEqual(44);
  expect(details.clear).toBe(true);
  expect(details.visible).toBe(true);
}

test('storybook integration: Hearts shows the card to confirm and lets the player revise it after rotation', async ({
  page,
}) => {
  await openHearts(page, 'screens-games-hearts-board--confirm-before-playing');
  const play = page.getByTestId('game-session-board-play');
  const two = page.getByTestId('game-session-board-card-2S');
  const eight = page.getByTestId('game-session-board-card-8S');
  for (const [width, height] of [
    [390, 844],
    [320, 454],
    [568, 320],
    [667, 375],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(two).toHaveAttribute('aria-pressed', 'true');
    await expect(play).toHaveText('Play 2♠');
    await expect(play).toHaveAccessibleName('Play 2♠');
    await expect(play).toHaveAccessibleDescription('Two of spades chosen.');
    await checkPlayButton(play);
  }
  await eight.tap();
  await expect(two).toHaveAttribute('aria-pressed', 'false');
  await expect(play).toHaveText('Play 8♠');
  await expect(play).toHaveAccessibleDescription('Eight of spades chosen.');
  await eight.press('Enter');
  await expect(play).toBeDisabled();
  await expect(play).toBeEmpty();
  await two.press('Enter');
  await expect(play).toHaveText('Play 2♠');
});

test('storybook integration: Hearts accepts each card of a trick only after its own confirmation', async ({
  page,
}) => {
  await openHearts(page, 'screens-games-hearts-interaction--confirm-each-play');
  const board = page.getByTestId('game-session-board');
  const hand = page.getByRole('toolbar', { name: 'Your hand' });
  const play = page.getByTestId('game-session-board-play');
  for (const index of [0, 1, 2])
    await hand.getByRole('button').nth(index).tap();
  await page.getByTestId('game-session-board-pass').tap();
  await expect(board).toHaveAttribute('data-position', /:play:/);
  for (const input of ['touch', 'keyboard', 'touch', 'keyboard']) {
    await expect(play).toBeDisabled();
    const before = await board.getAttribute('data-position');
    const legal = hand.locator('button[aria-disabled="false"]').first();
    const id = await legal.getAttribute('data-testid');
    if (!id || !before) throw new Error('Missing live hand or table position');
    if (input === 'keyboard') await legal.press('Enter');
    else await legal.tap();
    await expect(board).toHaveAttribute('data-position', before);
    await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', 'true');
    await expect(play).toHaveText(/^Play (?:10|[2-9JQKA])[♣♦♠♥]$/);
    if (input === 'keyboard') await play.press('Enter');
    else await play.tap();
    await expect(board).not.toHaveAttribute('data-position', before);
    await expect(page.getByTestId(id)).toHaveCount(0);
  }
  await expect(page.getByTestId('game-session-board-center')).toContainText(
    'took the trick'
  );
});
