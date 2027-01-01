import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../../storybook/browser-test';
import {
  captureBattleEvidence,
  captureBattleLayout,
  openBattleStory,
  outlastLockOn,
  settleMotion,
} from '../evidence';

test.use({
  viewport: { width: 390, height: 844 },
  video: 'retain-on-failure',
  trace: 'retain-on-failure',
});

async function expectSalvoTargets(page: Page, showSwitch: boolean) {
  const part = (id: string) => page.getByTestId(`game-session-board-${id}`);
  const grid = part('target-grid');
  const first = await part('target-a1').boundingBox();
  const row = await grid.locator('[data-corner="row"]').first().boundingBox();
  const column = await grid
    .locator('[data-corner="column"]')
    .first()
    .boundingBox();
  if (!row || !column || !first) throw new Error('Missing salvo coordinates');
  expect(row.x + row.width).toBeLessThanOrEqual(first.x);
  expect(column.y + column.height).toBeLessThanOrEqual(first.y);
  expect(Math.min(first.width, first.height)).toBeGreaterThanOrEqual(24);
  const actions = ['salvo-fire', 'salvo-clear'];
  if (showSwitch) actions.push('view-own', 'view-target');
  for (const id of actions) {
    const button = part(id);
    await expect(button).toBeInViewport({ ratio: 1 });
    expect((await button.boundingBox())?.height, id).toBeGreaterThanOrEqual(44);
    await button.click({ trial: true });
  }
}

test('storybook integration: Battleship salvo previews the shots in order before firing', async ({
  page,
}) => {
  await openBattleStory(page, 'screens-games-battleship-board--salvo-armed');
  const part = (id: string) => page.getByTestId(`game-session-board-${id}`);
  const status = part('salvo-status');
  const fire = part('salvo-fire');
  for (const [width, height] of [
    [320, 454],
    [320, 568],
    [568, 320],
    [740, 330],
    [844, 390],
    [932, 430],
    [1024, 400],
    [1024, 768],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await settleMotion(page);
    await expect(fire).toHaveAccessibleDescription(
      '5 of 5 targets armed. Ready to fire. B2, D4, F6, H8, J10'
    );
    await expect(status).toBeInViewport({ ratio: 1 });
    const bounds = await status.boundingBox();
    const last = await part('target-j10').boundingBox();
    const button = await fire.boundingBox();
    if (!bounds || !last || !button) throw new Error('Missing salvo controls');
    expect(
      bounds.y >= last.y + last.height || bounds.x >= last.x + last.width
    ).toBe(true);
    expect(button.y).toBeGreaterThanOrEqual(bounds.y + bounds.height);
    expect(
      await status.evaluate((el) => el.scrollWidth <= el.clientWidth)
    ).toBe(true);
    await expectSalvoTargets(page, height !== 454);
    if (width === 568) {
      await part('target-c2').click();
      await expect(part('salvo-refusal')).toBeVisible();
      expect(await fire.boundingBox()).toEqual(button);
      await fire.click({ trial: true });
    }
  }
  await part('target-d4').click();
  await expect(fire).toBeDisabled();
  await expect(fire).toHaveAccessibleDescription(
    '4 of 5 targets armed. Select 1 more. B2, F6, H8, J10'
  );
  await part('target-a1').click();
  await expect(fire).toHaveAccessibleDescription(
    '5 of 5 targets armed. Ready to fire. B2, F6, H8, J10, A1'
  );
  await fire.click();
  await expect(part('target-a1')).toHaveAccessibleName(/A1: miss/);
  await expect(part('target-d4')).not.toHaveAccessibleName(/latest shot/);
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
    await expect(page.getByTestId('board-moves')).toBeVisible();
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
    await page.getByTestId('board-moves').click();
    await expect(page.getByTestId('game-session-record')).toBeVisible();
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

test('storybook integration: Battleship spectators can switch named fleets and review shots on a phone', async ({
  page,
}) => {
  await openBattleStory(page, 'screens-games-battleship-board--watching');
  const own = page.getByRole('radio', { name: 'avery', exact: true });
  const target = page.getByRole('radio', { name: 'jordan_plays', exact: true });
  const review = page.getByRole('button', { name: 'Review shots' });
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [320, 454],
    [568, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    await settleMotion(page);
    for (const button of [own, target, review]) {
      await expect(button).toBeInViewport({ ratio: 1 });
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    for (const player of [own, target]) {
      expect(
        await player.evaluate((button) => {
          const label = button.firstElementChild;
          return (
            label !== null &&
            label.scrollWidth <= label.clientWidth &&
            label.scrollHeight <=
              Number.parseFloat(getComputedStyle(label).lineHeight)
          );
        })
      ).toBe(true);
    }
    await target.click();
    await expect(target).toBeChecked();
    await expect(
      page.getByTestId('game-session-board-target-grid')
    ).toBeVisible();
    await review.click();
    const comparison = page.getByRole('dialog', { name: 'Shot comparison' });
    await expect(comparison).toBeVisible();
    await page.getByTestId('game-session-board-review-close').click();
    await expect(comparison).toBeHidden();
    await expect(target).toBeChecked();
    await own.click();
    await expect(own).toBeChecked();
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

async function expectGridSteady(
  locator: Locator,
  initial: { x: number; y: number; width: number; height: number },
  label: string
): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Missing grid at ${label}`);
  for (const side of ['x', 'y', 'width', 'height'] as const)
    expect(
      Math.abs(box[side] - initial[side]),
      `${label} ${side}`
    ).toBeLessThanOrEqual(1);
}

async function verifyVsBotInteractions(
  page: Page,
  initial: { x: number; y: number; width: number; height: number }
): Promise<void> {
  const grid = page.getByTestId('game-session-board-target-grid');
  const ownGrid = page.getByTestId('game-session-board-own-grid');
  await page.getByRole('button', { name: /likely spots/i }).click();
  await expect(
    page.getByRole('button', { name: 'Hide likely spots' })
  ).toBeVisible();
  await expectGridSteady(grid, initial, 'density-on');
  await page.getByTestId('game-session-board-target-e5').click();
  await expect(page.getByTestId('game-session-board-lock-on')).toBeVisible();
  await expectGridSteady(grid, initial, 'lock-on');
  await page.getByTestId('game-session-board-target-e5').click();
  await expectGridSteady(grid, initial, 'lock-cancelled');
  await page.getByTestId('game-session-board-view-own').click();
  await expectGridSteady(ownGrid, initial, 'own-fleet');
  await page.getByTestId('game-session-board-view-target').click();
  await expectGridSteady(grid, initial, 'back-to-target');
  await page.getByTestId('game-session-board-target-e5').click();
  await outlastLockOn(page);
  await expect(
    page.getByTestId('game-session-board-target-e5')
  ).toHaveAccessibleName(/E5: miss/);
  await expectGridSteady(grid, initial, 'after-shot-opponent-turn');
}

test('storybook integration: battleship vs-bot phone board stays wide, uncluttered, and steady', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 414, height: 896 });
  await openBattleStory(page, 'screens-games-battleship-board--vs-bot', info);
  try {
    const initial = await page
      .getByTestId('game-session-board-target-grid')
      .boundingBox();
    const rosterBox = await page
      .getByTestId('game-session-board-target-roster')
      .boundingBox();
    const switchBox = await page
      .getByTestId('game-session-board-view')
      .boundingBox();
    const densityBox = await page
      .getByRole('button', { name: /likely spots/i })
      .boundingBox();
    if (!initial || !rosterBox || !switchBox || !densityBox)
      throw new Error('Missing vs-bot battleship elements');

    expect(initial.width).toBeGreaterThanOrEqual(380);
    expect(rosterBox.y).toBeGreaterThanOrEqual(initial.y + initial.height);
    expect(Math.abs(switchBox.y - densityBox.y)).toBeLessThanOrEqual(4);
    await expect(page.locator('[data-game-board-content]')).not.toHaveAttribute(
      'style',
      /zoom/
    );
    expect(
      await page
        .locator('[data-component="BattleshipConfirmationSlot"]')
        .last()
        .evaluate((node) => ({
          quiet: node.getAttribute('data-quiet'),
          background: getComputedStyle(node).backgroundColor,
        }))
    ).toEqual({ quiet: 'true', background: 'rgba(0, 0, 0, 0)' });

    await verifyVsBotInteractions(page, initial);
    await expect(page.locator('[data-game-board-content]')).not.toHaveAttribute(
      'style',
      /zoom/
    );
  } finally {
    await captureBattleEvidence(page, info);
  }
});

test('storybook integration: radar keeps every selectable cell large enough on a phone', async ({
  page,
}) => {
  await openBattleStory(page, 'screens-games-battleship-board--radar');
  const cells = page.locator(
    'button[data-testid^="game-session-board-target-"][data-cell]:enabled'
  );
  await expect(cells.first()).toBeVisible();
  const smallest = await cells.evaluateAll((buttons) =>
    Math.min(
      ...buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return Math.min(box.width, box.height);
      })
    )
  );
  expect(smallest).toBeGreaterThanOrEqual(24);
});

test('storybook integration: replay analysis leaves the fleet switch clear of the board', async ({
  page,
}) => {
  await openBattleStory(page, 'screens-games-battleship-review--replay-moves');
  const grid = page.getByTestId('game-session-board-target-grid');
  const own = page.getByTestId('game-session-board-view-own');
  const target = page.getByTestId('game-session-board-view-target');
  const board = await grid.boundingBox();
  if (!board) throw new Error('Missing replay grid');
  for (const control of [own, target]) {
    const box = await control.boundingBox();
    if (!box) throw new Error('Missing fleet switch');
    expect(box.height).toBeGreaterThanOrEqual(24);
    expect(box.y).toBeGreaterThanOrEqual(board.y + board.height);
  }
  await target.press('ArrowLeft');
  await expect(grid).toBeHidden();
  await own.press('ArrowRight');
  await expect(grid).toBeVisible();
});

test('storybook integration: compact replay keeps square shots and a reachable shot record', async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [320, 740],
    [599, 360],
    [600, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openBattleStory(
      page,
      'screens-games-battleship-review--replay-moves'
    );
    const grid = page.getByTestId('game-session-board-target-grid');
    await expect(grid).toBeInViewport({ ratio: 1 });
    if (width === 320)
      await expect(page.locator('[data-game-players]')).toBeInViewport({
        ratio: 1,
      });
    for (const name of ['First shot', 'Final position', 'Hide analysis']) {
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(24);
    }
    const cells = grid.locator('[data-cell]');
    await expect(cells).toHaveCount(100);
    const square = await cells.evaluateAll((shots) =>
      shots.every((shot) => {
        const { width, height } = shot.getBoundingClientRect();
        return Math.min(width, height) >= 25 && Math.abs(width - height) < 1;
      })
    );
    expect(square).toBe(true);
    const review = page.getByTestId('game-session-board-review-shots');
    await review.scrollIntoViewIfNeeded();
    await expect(page.getByText(/^Shot 9 of 33/)).toBeInViewport({ ratio: 1 });
    await expect(review).toBeInViewport({ ratio: 1 });
  }
});
