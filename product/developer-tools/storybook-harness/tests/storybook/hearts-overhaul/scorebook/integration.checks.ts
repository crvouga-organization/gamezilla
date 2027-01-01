import { expect, test } from '../../../../storybook/browser-test';
import { openHearts } from '../evidence';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('storybook integration: Hearts opens the exact scored trick and lets the player replay every card and return', async ({
  page,
}) => {
  await openHearts(page, 'screens-games-hearts-variants--moon-defense-review');
  const board = page.getByTestId('game-session-board');
  const initial = await board.getAttribute('data-position');
  if (!initial) throw new Error('Expected a recorded Hearts deal');
  const scores = page.locator('details[data-hearts-guide="scores"]');
  const jump = scores.getByRole('button', { name: 'Review trick 11' });
  const caption = page.locator('[data-review-caption] p');
  const back = page.locator('[data-trick-pile]');
  const step = page.locator('[data-trick-step]');
  for (const [width, height, touch] of [
    [320, 454, true],
    [568, 320, true],
    [1280, 720, false],
  ] as const) {
    await page.setViewportSize({ width, height });
    if (!(await jump.isVisible()))
      await scores.locator('summary').press('Enter');
    await expect(jump).toBeInViewport({ ratio: 1 });
    if (touch) await jump.tap();
    else await jump.press('Enter');
    await expect(scores.getByRole('table')).toBeHidden();
    await expect(back).toBeFocused();
    await expect(back).toHaveAccessibleName('Back to table');
    await expect(caption).toContainText(
      'Trick 11 of 13 · avery played Five of hearts.'
    );
    await expect(caption).toContainText('jordan_plays won with 10♥.');
    await expect(step).toHaveAccessibleName('Replay trick');
    for (const count of [1, 2, 3, 4]) {
      if (touch) await step.tap();
      else await step.press('Enter');
      await expect(step).toHaveAccessibleName(
        count === 4 ? 'Replay trick' : 'Next card'
      );
    }
    await expect(caption).toContainText(
      'Trick 11 of 13 · avery played Five of hearts.'
    );
    if (touch) await back.tap();
    else await back.press('Enter');
    await expect(caption).toHaveCount(0);
    await expect(board).toHaveAttribute('data-position', initial);
    await expect(back).toHaveAccessibleName('13 · Review deal 1');
  }
});

test('storybook integration: Hearts ties a completed deal to the players and returns to the same table', async ({
  page,
}) => {
  await openHearts(page, 'screens-games-hearts-variants--moon-defense-review');
  const board = page.getByTestId('game-session-board');
  const initial = await board.getAttribute('data-position');
  if (!initial) throw new Error('Expected a recorded Hearts deal');
  const scores = page.locator('details[data-hearts-guide="scores"]');
  const summary = scores.locator('summary');
  const table = scores.getByRole('table');
  const note = table.getByText(/Trick 11 · avery played 5♥ last/);
  const region = scores.getByRole('region', { name: 'Score progression' });
  for (const size of [
    { width: 390, height: 844 },
    { width: 320, height: 454 },
    { width: 568, height: 320 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    if (!(await table.isVisible())) await summary.press('Enter');
    await expect(summary.getByText('Back to table')).toBeVisible();
    await expect(table.getByRole('columnheader')).toHaveText([
      'Totals',
      'avery',
      'jordan_plays',
      'morgan',
      'robin_42',
    ]);
    await expect(table.getByRole('rowheader')).toHaveText('Deal 1');
    await expect(note).toContainText(
      'J♥ would take 4 penalty points and stop jordan_plays’s moon.'
    );
    await expect(note).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => region.evaluate((box) => box.scrollWidth - box.clientWidth))
      .toBeLessThanOrEqual(1);
    await summary.tap();
    await expect(table).toBeHidden();
    await expect(summary.getByText('Score progression')).toBeVisible();
    await expect(board).toHaveAttribute('data-position', initial);
  }
});
