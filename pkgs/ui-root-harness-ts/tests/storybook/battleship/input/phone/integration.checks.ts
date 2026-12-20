import { expect, test } from '../../../../../storybook/browser-test';
import { openBattleStory } from '../../evidence';
import { defineInputChecks } from '../checks';
import { defineLockedInspectionChecks } from '../locked-checks';

const viewport = { width: 390, height: 844 };
test.use({
  viewport,
  hasTouch: true,
  video: { mode: 'retain-on-failure', size: viewport },
  trace: 'retain-on-failure',
});

test.describe('phone', () => {
  defineInputChecks();
  defineLockedInspectionChecks();
  defineShortPhoneReplayCheck();

  test('storybook integration: battleship phone target board stays put when turns switch', async ({
    page,
  }, info) => {
    await openBattleStory(
      page,
      'screens-games-battleship-board--your-turn',
      info
    );
    const yourTurn = await page
      .getByTestId('game-session-board-target-grid')
      .boundingBox();
    await openBattleStory(
      page,
      'screens-games-battleship-board--waiting-for-opponent',
      info
    );
    await page.getByTestId('game-session-board-view-target').click();
    const waiting = await page
      .getByTestId('game-session-board-target-grid')
      .boundingBox();
    if (!yourTurn || !waiting) throw new Error('Missing target grid');
    expect(Math.abs(yourTurn.y - waiting.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(yourTurn.height - waiting.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(yourTurn.width - waiting.width)).toBeLessThanOrEqual(1);
  });
});

function defineShortPhoneReplayCheck() {
  test('storybook integration: battleship replay preserves the board and touch controls on a short phone', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openBattleStory(page, 'screens-games-battleship-board--won', info);
    const result = page.getByRole('dialog', { name: 'Game over' });
    await result.getByRole('button', { name: 'Close', exact: true }).tap();
    await expect(result).toBeHidden();
    const grid = page.getByTestId('game-session-board-target-grid');
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const initial = await grid.boundingBox();
    if (!initial) throw new Error('Missing target grid');
    await button('Replay moves').tap();
    await expect(button('Close replay')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    for (const name of [
      'First shot',
      'Previous shot',
      'Next shot',
      'Final position',
    ]) {
      await expect(button(name)).toBeInViewport({ ratio: 1 });
      expect((await button(name).boundingBox())?.height).toBeGreaterThanOrEqual(
        24
      );
    }
    await button('First shot').tap();
    await expect(button('Next shot')).toBeEnabled();
    await button('Next shot').tap();
    await button('Analyze shot').tap();
    await expect(button('Hide analysis')).toBeVisible();
    await button('Close replay').focus();
    await page.keyboard.press('Enter');
    await expect(button('Replay moves')).toBeFocused();
    await expect(button('Next shot')).toHaveCount(0);
    await expect
      .poll(async () => {
        const after = await grid.boundingBox();
        if (!after) return Infinity;
        return Math.max(
          Math.abs(after.width - initial.width),
          Math.abs(after.y - initial.y)
        );
      })
      .toBeLessThanOrEqual(1);
  });
}
