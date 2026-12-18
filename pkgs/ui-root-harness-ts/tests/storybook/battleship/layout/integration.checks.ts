import { expect, test } from '../../../../storybook/browser-test';
import {
  captureBattleEvidence,
  captureBattleLayout,
  openBattleStory,
  settleMotion,
} from '../evidence';

test.use({
  viewport: { width: 390, height: 844 },
  video: 'retain-on-failure',
  trace: 'retain-on-failure',
});

// regression: battleship-target-instructions-crowd-cells
test('storybook integration: battleship targeting instructions label their surface', async ({
  page,
}, info) => {
  await openBattleStory(page, 'screens-games-battleship-board--opening');
  try {
    const map = page.getByTestId('game-session-board-target-grid');
    const roster = page.getByTestId('game-session-board-target-roster');
    const fire = page.getByTestId('game-session-board-confirmation');
    await expect(page.getByTestId('game-session-board-region')).toHaveCount(0);
    await expect(fire).toHaveText('Tap a cell to fire');
    const mapBounds = await map.boundingBox();
    const rosterBounds = await roster.boundingBox();
    const fireBounds = await fire.boundingBox();
    if (!mapBounds || !rosterBounds || !fireBounds)
      throw new Error('Target board is not visible');
    expect(mapBounds.y + mapBounds.height).toBeLessThanOrEqual(rosterBounds.y);
    expect(fireBounds.y).toBeGreaterThanOrEqual(mapBounds.y + mapBounds.height);
    expect(mapBounds.x).toBe(0);
    expect(mapBounds.width).toBe(390);
  } finally {
    await captureBattleEvidence(page, info);
  }
});

// regression: battleship-phone-shot-history-overflow
test('storybook integration: battleship shot history keeps the own seat on a phone', async ({
  page,
}, info) => {
  await openBattleStory(
    page,
    'screens-games-battleship-board--fire-a-shot',
    info
  );
  try {
    await expect(page.getByTestId('game-session-record')).toBeVisible();
    for (const id of [
      'game-session-board-target-key',
      'game-session-seat-near',
    ]) {
      const bounds = await page.getByTestId(id).boundingBox();
      if (!bounds) throw new Error(`${id} is not visible`);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
    }
    expect(
      await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)
    ).toBe(0);
  } finally {
    await captureBattleEvidence(page, info);
  }
});

// regression: battleship-placement-heading-band
// regression: phone-floating-bars-crowd-stage
test('storybook integration: battleship placement heading sits on its board on a phone', async ({
  page,
}, info) => {
  await openBattleStory(page, 'screens-games-battleship-setup--partial', info);
  const heading = await page
    .getByTestId('game-session-setup-progress')
    .boundingBox();
  const guidance = await page
    .getByTestId('game-session-setup-guidance')
    .boundingBox();
  const grid = await page.getByTestId('game-session-setup-grid').boundingBox();
  if (!heading || !guidance || !grid) throw new Error('Placement not shown');
  expect(grid.y - (heading.y + heading.height)).toBeLessThanOrEqual(8);
  expect(guidance.y).toBeGreaterThanOrEqual(grid.y + grid.height);
  expect(guidance.y + guidance.height).toBeLessThanOrEqual(844);
});

// regression: battleship-sink-line-pushes-seat
test('storybook integration: battleship own seat stays on a phone after the rival sinks a ship', async ({
  page,
}, info) => {
  await openBattleStory(
    page,
    'screens-games-battleship-board--sunk-by-rival',
    info
  );
  for (const id of [
    'game-session-board-confirmation',
    'game-session-seat-near',
  ]) {
    const box = await page.getByTestId(id).boundingBox();
    if (!box) throw new Error(`${id} is not shown`);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
  }
});

// regression: battleship-phone-switch-clipped
// regression: battleship-finished-board-pushes-seat
// regression: battleship-finished-board-ignores-place-line
test('storybook integration: battleship finished game keeps the switch and own seat on a phone', async ({
  page,
}, info) => {
  for (const story of ['won', 'lost']) {
    await openBattleStory(
      page,
      `screens-games-battleship-board--${story}`,
      info
    );
    await page
      .getByRole('dialog', { name: 'Game over' })
      .getByTestId('game-result-close')
      .click();
    await settleMotion(page);
    const board = page.locator(
      '[data-shown="true"] [data-component="CellGridBoard"]'
    );
    const boardBox = await board.boundingBox();
    if (!boardBox) throw new Error('Missing finished fleet board');
    expect(boardBox.x).toBeGreaterThanOrEqual(0);
    expect(boardBox.x + boardBox.width).toBeLessThanOrEqual(390);
    const segments = page
      .getByTestId('game-session-board-view')
      .getByRole('radio');
    await expect(segments).toHaveCount(2);
    for (const button of await segments.all()) {
      expect(
        await button.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return node.contains(
            document.elementFromPoint(box.x + box.width / 2, box.bottom - 1)
          );
        })
      ).toBe(true);
    }
    const layout = await captureBattleLayout(page, info);
    for (const id of ['game-session-board-view', 'game-session-seat-near']) {
      const box = await page.getByTestId(id).boundingBox();
      if (!box) throw new Error(`${story}: ${id} is not shown`);
      if (box.y + box.height > 844)
        throw new Error(
          `${story}: ${id} ends at ${box.y + box.height}px\n${JSON.stringify(layout)}`
        );
    }
  }
});

// regression: battleship-fleet-switch-overshoot-shrinks-board
test('storybook integration: switching fleets never widens the board region past its edge', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openBattleStory(page, 'screens-games-battleship-board--opening');
  const radios = page.getByTestId('game-session-board-view').getByRole('radio');
  await radios.nth(0).click();
  await settleMotion(page);
  await radios.nth(1).click();
  const overshoot = await page.evaluate(() => {
    const region = document.querySelector('[data-game-board]');
    const indicator = document.querySelector(
      '[data-component="SegmentIndicator"]'
    );
    if (!region || !indicator) throw new Error('No board region or switch');
    const springs = indicator.getAnimations();
    let widest = 0;
    for (let at = 0; at <= 240; at += 10) {
      for (const spring of springs) {
        spring.pause();
        spring.currentTime = at;
      }
      widest = Math.max(widest, region.scrollWidth - region.clientWidth);
    }
    for (const spring of springs) spring.finish();
    return widest;
  });
  expect(overshoot).toBe(0);
  await expect(page.locator('[data-game-board-content]')).not.toHaveAttribute(
    'style',
    /zoom/
  );
});
