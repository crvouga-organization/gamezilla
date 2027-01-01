import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { timingTrace } from '../../../storybook/timing-trace';
import {
  accessibility,
  capture,
  counts,
  openSokoban,
} from '../sokoban-overhaul/evidence';
import { measureSokoban } from '../sokoban-overhaul/responsiveness';

const viewport = { width: 390, height: 844 };
test.use({
  viewport,
  video: { mode: 'retain-on-failure', size: viewport },
  trace: timingTrace,
});

async function expectTrapBesideBoard(page: Page) {
  const alert = page.getByTestId('sokoban-deadlock');
  await expect(alert).toBeInViewport({ ratio: 1 });
  await expect(alert.getByRole('alert')).toBeVisible();
  await expect(page.getByTestId('sokoban-board')).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      alert.evaluate((warning) => {
        const room = warning.closest('[data-game-information]');
        const board = room
          ?.closest('[data-game-board-stage]')
          ?.querySelector('[data-game-surface="sokoban"]');
        if (!board || !room) return false;
        const panel = room.getBoundingClientRect();
        const content = warning.getBoundingClientRect();
        const game = board.getBoundingClientRect();
        return (
          content.top >= panel.top - 1 &&
          content.bottom <= panel.bottom + 1 &&
          content.left >= panel.left - 1 &&
          content.right <= panel.right + 1 &&
          (content.left >= game.right || content.bottom <= game.top)
        );
      })
    )
    .toBe(true);
}

async function expectMarkedCrate(page: Page) {
  await expectTrapBesideBoard(page);
  await expect(page.getByRole('alert')).toContainText(
    'Marked crate F4 can’t reach a goal.'
  );
  const stuck = page.getByTestId('sokoban-board').getByRole('img', {
    name: 'F4: floor, stuck crate, column 6, row 4',
  });
  await expect(stuck).toBeVisible();
  return stuck;
}

test.describe('Sokoban trap advice', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });

  test('storybook integration: inspect a stuck crate by keyboard and step back on a short phone', async ({
    page,
  }) => {
    await openSokoban(page, 'puzzle--fresh');
    const board = page.getByTestId('sokoban-board');
    const before = await board.boundingBox();
    for (let step = 1; step <= 3; step++) {
      await board.press('ArrowRight');
      await counts(page, step, step);
    }
    const advice = page.getByTestId('sokoban-deadlock-explain');
    const stuck = await expectMarkedCrate(page);
    expect(await board.boundingBox()).toEqual(before);
    await advice.press('Enter');
    await expect(page.getByRole('dialog')).toContainText(
      'Turn the crate earlier'
    );
    await expect(page.getByTestId('sokoban-deadlock-recovery')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(advice).toBeFocused();
    await expectTrapBesideBoard(page);
    await page.getByTestId('sokoban-deadlock-undo').tap();
    await expect(page.getByTestId('sokoban-deadlock')).toHaveCount(0);
    await expect(stuck).toHaveCount(0);
    await expect(
      board.getByRole('img', { name: 'E4: goal, crate' })
    ).toBeVisible();
    await counts(page, 2, 2);
    await expect(board).toBeFocused();
    expect(await board.boundingBox()).toEqual(before);
  });

  test('storybook integration: a corner warning without undo leaves the warehouse playable after rotation', async ({
    page,
  }) => {
    await openSokoban(page, 'puzzle--dense-maximum-board');
    const board = page.getByTestId('sokoban-board');
    await expectTrapBesideBoard(page);
    await expect(page.getByTestId('sokoban-deadlock-undo')).toHaveCount(0);
    await page.setViewportSize({ width: 568, height: 320 });
    await expectTrapBesideBoard(page);
    await page.getByRole('button', { name: 'Why am I stuck?' }).tap();
    await expect(page.getByRole('dialog')).toContainText('S7, S11, S15');
    await page.getByTestId('sokoban-deadlock-close').tap();
    await page.getByRole('button', { name: 'Zoom in on worker' }).tap();
    await expect(board.getByRole('img')).toHaveCount(36);
    await board.press('ArrowRight');
    await counts(page, 1, 0);
    await expectTrapBesideBoard(page);
    await page.getByTestId('sokoban-deadlock-undo').press('Enter');
    await counts(page, 0, 0);
    await expect(page.getByTestId('sokoban-deadlock-undo')).toHaveCount(0);
    await expectTrapBesideBoard(page);
  });
});

test('storybook integration: Sokoban maximum board input and frame evidence', async ({
  page,
}, info) => {
  await openSokoban(page, 'puzzle--maximum-board');
  const board = page.getByTestId('sokoban-board');
  await expect(board.getByRole('img')).toHaveCount(400);
  await capture(page, info, 'maximum-board');
  await board.press('ArrowRight');
  await board.press('ArrowRight');
  await counts(page, 2, 2);
  await expect(page.getByTestId('sokoban-solved')).toHaveText(
    'All crates are on goals'
  );
  await measureSokoban(page, info, 4);
  await capture(page, info, 'maximum-board-after-movement');
  await accessibility(page, info);
});

// regression: sokoban-move-rebuilds-every-tile
// regression: profile-wait-rule-restyles-every-page
test('storybook integration: Sokoban dense maximum board input and frame evidence', async ({
  page,
}, info) => {
  await openSokoban(page, 'puzzle--dense-maximum-board');
  const board = page.getByTestId('sokoban-board');
  await expect(board.getByRole('img')).toHaveCount(400);
  await capture(page, info, 'dense-maximum-board');
  const initial = await board.boundingBox();
  await expect(page.getByTestId('sokoban-deadlock-undo')).toHaveCount(0);
  await measureSokoban(page, info, 4, 0);
  await expect(page.getByTestId('sokoban-deadlock-undo')).toBeVisible();
  expect(await board.boundingBox()).toEqual(initial);
  await capture(page, info, 'dense-maximum-board-after-movement');
  await accessibility(page, info);
});
