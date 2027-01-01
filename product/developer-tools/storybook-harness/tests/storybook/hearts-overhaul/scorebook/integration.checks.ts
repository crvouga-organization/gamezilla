import { expect, test } from '../../../../storybook/browser-test';
import { openHearts } from '../evidence';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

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
