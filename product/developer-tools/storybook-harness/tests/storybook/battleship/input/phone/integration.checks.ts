import { expect, test } from '../../../../../storybook/browser-test';
import { openBattleStory, settleMotion } from '../../evidence';
import { center, touch } from '../../gestures/input';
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
  defineReplayAnalysisCheck();
  defineShortPhoneReplayCheck();
  defineShortPhoneTargetCheck();
  definePrivateSetupCheck();

  defineSalvoFleetCheck();
  defineSalvoFeedbackCheck();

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

function defineSalvoFleetCheck() {
  test('storybook integration: battleship salvo fleets stay reachable by swipe and keyboard', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openBattleStory(page, 'screens-games-battleship-board--salvo-armed');
    const part = (id: string) => page.getByTestId(`game-session-board-${id}`);
    const own = part('view-own');
    const target = part('view-target');
    const input = await touch(page);
    try {
      await input.send('touchStart', [await center(part('target-e9'))]);
      for (const cell of ['e8', 'e6', 'e4', 'e2'])
        await input.send('touchMove', [await center(part(`target-${cell}`))]);
      await input.send('touchEnd', []);
    } finally {
      await input.close();
    }
    await expect(own).toBeInViewport({ ratio: 1 });
    await own.tap();
    await expect(own).toHaveAttribute('aria-checked', 'true');
    await target.tap();
    await expect(target).toHaveAttribute('aria-checked', 'true');
    await part('target-j10').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(target).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(own).toBeFocused();
    await expect(own).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(target).toHaveAttribute('aria-checked', 'true');
    await expect(part('salvo-fire')).toHaveAccessibleDescription(
      '5 of 5 targets armed. Ready to fire. B2, D4, F6, H8, J10'
    );
  });
}

function defineSalvoFeedbackCheck() {
  test('storybook integration: battleship salvo refusal leaves the grid and firing summary clear', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await openBattleStory(page, 'screens-games-battleship-board--salvo-armed');
    const part = (id: string) => page.getByTestId(`game-session-board-${id}`);
    await part('target-c2').tap();
    const refusal = part('salvo-refusal');
    await expect(refusal).toHaveAttribute('role', 'status');
    for (const [width, height] of [
      [568, 320],
      [740, 330],
      [801, 320],
      [932, 430],
    ] as const) {
      await page.setViewportSize({ width, height });
      await settleMotion(page);
      await expect(refusal).toBeInViewport({ ratio: 1 });
      const note = await refusal.boundingBox();
      const grid = await part('target-grid').boundingBox();
      const status = await part('salvo-status').boundingBox();
      if (!note || !grid || !status) throw new Error('Missing Salvo feedback');
      expect(note.x).toBeGreaterThanOrEqual(grid.x + grid.width);
      expect(note.y + note.height).toBeLessThanOrEqual(status.y);
      await expect(part('salvo-fire')).toBeEnabled();
      for (const button of [part('salvo-fire'), part('salvo-clear')]) {
        await expect(button).toBeInViewport({ ratio: 1 });
        expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    }
    await part('target-b2').tap();
    await expect(refusal).toHaveCount(0);
    await expect(part('salvo-fire')).toBeDisabled();
    await part('target-c2').tap();
    await expect(part('salvo-fire')).toBeEnabled();
  });
}

function defineShortPhoneTargetCheck() {
  test('storybook integration: battleship keeps the turn, last row and shot controls in view on a short phone', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 480 });
    await openBattleStory(
      page,
      'screens-games-battleship-board--sunk-by-rival',
      info
    );
    const grid = page.getByTestId('game-session-board-target-grid');
    const last = page.getByTestId('game-session-board-target-j10');
    const own = page.getByTestId('game-session-board-view-own');
    for (const element of [
      page.getByTestId('game-session-status'),
      grid,
      own,
      page.getByRole('button', { name: 'Show likely spots' }),
    ]) {
      await expect(element).toBeInViewport({ ratio: 1 });
    }
    expect((await last.boundingBox())?.height).toBeGreaterThanOrEqual(32);
    await last.tap();
    const lock = page.getByTestId('game-session-board-lock-on');
    await expect(lock).toContainText('Locking on J10');
    await expect(lock).toBeInViewport({ ratio: 1 });
    await expect(grid).toBeInViewport({ ratio: 1 });
    await own.tap();
    await expect(
      page.getByTestId('game-session-board-own-grid')
    ).toBeInViewport({ ratio: 1 });
  });
}

function defineReplayAnalysisCheck() {
  test('storybook integration: battleship shows the whole shot analysis above the phone footer', async ({
    page,
  }, info) => {
    await openBattleStory(
      page,
      'screens-games-battleship-review--replay-moves',
      info
    );
    const hint = page.getByText(/Relative density/);
    const hide = page.getByRole('button', { name: 'Hide analysis' });
    await expect(hint).toContainText('Check both ends before switching lanes.');
    await expect(hint).toBeInViewport({ ratio: 1 });
    await hide.tap();
    await expect(hint).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 740 });
    await page.getByRole('button', { name: 'Analyze shot' }).tap();
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(hint).toBeInViewport({ ratio: 1 });
    await hide.tap();
    await expect(hint).toHaveCount(0);
  });
}

function labelFitsButton(node: Element) {
  const box = node.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(node);
  const label = range.getBoundingClientRect();
  return (
    label.left >= box.left &&
    label.right <= box.right &&
    label.top >= box.top &&
    label.bottom <= box.bottom
  );
}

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
    const hint = page.getByText(/Relative density/);
    await expect(hint).toHaveCount(0);
    await button('Analyze shot').tap();
    await expect(button('Hide analysis')).toBeVisible();
    await expect(hint).toBeInViewport({ ratio: 1 });
    await expect(grid).toBeInViewport({ ratio: 1 });
    expect((await grid.boundingBox())?.width).toBeGreaterThanOrEqual(224);
    for (const name of ['Previous shot', 'Final position', 'Hide analysis']) {
      expect(await button(name).evaluate(labelFitsButton), name).toBe(true);
    }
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
    await button('Hide analysis').tap();
    await expect(hint).toHaveCount(0);
  });
}

function definePrivateSetupCheck() {
  test('storybook integration: private setup keeps the rated clock and the last row usable in landscape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 599, height: 360 });
    await openBattleStory(page, 'screens-matchmaking-private-setup--choosing');
    const menu = page.getByRole('button', { name: 'Game menu', exact: true });
    await expect(menu).toBeInViewport({ ratio: 1 });
    expect((await menu.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    const facts = page.locator(
      '[data-game-facts] [data-component="GameFacts"]'
    );
    await expect(facts).toContainText('5+0');
    const fits = () => facts.evaluate((el) => el.scrollWidth <= el.clientWidth);
    await expect.poll(fits).toBe(true);
    const cell = page.getByTestId('multiplayer-setup-cell-b10');
    for (const [width, height] of [
      [550, 320],
      [568, 320],
      [599, 360],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(menu).toBeInViewport({ ratio: 1 });
      await expect.poll(fits).toBe(true);
      await expect(cell).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByTestId('multiplayer-setup-cell-a1')
      ).toBeInViewport({ ratio: 1 });
      expect((await cell.boundingBox())?.width).toBeGreaterThanOrEqual(24);
    }
    await cell.tap();
    await expect(page.getByTestId('multiplayer-setup-choose')).toBeEnabled();
    await expect.poll(fits).toBe(true);
    await menu.tap();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}
