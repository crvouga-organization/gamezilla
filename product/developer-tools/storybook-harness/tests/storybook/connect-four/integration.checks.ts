import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { openBoard, touchSpectatorColumn } from './capture';
import { boardContext } from './matrix';

test.use(boardContext(390));

for (const story of ['drop-a-disc', 'watching'] as const) {
  test(`storybook integration: connect-four keeps a usable rack when resizing ${story} from desktop to phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBoard(page, story);
    const rack = page.getByTestId('game-session-board');
    const cells = await rack.getAttribute('data-cells');
    const width = () => rack.evaluate((element) => element.clientWidth);
    await expect.poll(width).toBeGreaterThan(400);
    await page.setViewportSize({ width: 320, height: 454 });
    await expect.poll(width).toBeGreaterThan(140);
    await expect(rack).toBeInViewport({ ratio: 1 });
    await expect(rack).toHaveAttribute('data-cells', cells ?? '');
    if (story === 'watching') {
      await touchSpectatorColumn(page);
      await expect(rack).toHaveAttribute('data-cells', cells ?? '');
    } else {
      await page.getByTestId('game-session-board-column-4').tap();
      await expect(rack).not.toHaveAttribute('data-cells', cells ?? '');
    }
  });
}

test('storybook integration: connect-four inspection keeps the winning line in view on a short phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await openBoard(page, 'lost');
  await page.getByTestId('game-result-close').click();
  const rack = page.getByTestId('game-session-board');
  const caption = page.getByTestId('game-session-board-rack-caption');
  await expect(caption).toHaveText('Last move · Column 4');
  await expect(caption).toBeVisible();
  await expect(rack).toBeInViewport({ ratio: 1 });
  const before = await rack.boundingBox();
  await page.getByTestId('game-show-result').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('game-session-board-column-1')).toBeFocused();
  await expect(
    page.getByTestId('game-session-board-keyboard-help')
  ).toBeVisible();
  await page.keyboard.press('7');
  await expect(page.getByTestId('game-session-board-column-7')).toBeFocused();
  await expect(rack).toBeInViewport({ ratio: 1 });
  expect(await rack.boundingBox()).toEqual(before);
  await page.keyboard.press('Shift+Tab');
  await expect(caption).toBeVisible();
  expect(await rack.boundingBox()).toEqual(before);
});

for (const [story, keys] of [
  ['drop-a-disc', '1–7 or ← → · Enter drops'],
  ['confirm-before-dropping', '1–7 or ← → · Enter twice'],
  ['watching', 'Inspect · 1–7 or ← →'],
] as const) {
  test(`storybook integration: connect-four keeps a steady short-phone rack for ${story}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openBoard(page, story);
    const rack = page.getByTestId('game-session-board');
    const column = page.getByTestId('game-session-board-column-7');
    const guide = page.getByTestId('game-session-board-keyboard-help');
    await expect(guide).toBeHidden();
    const before = await rack.boundingBox();
    const cells = await rack.getAttribute('data-cells');
    await page.getByTestId('game-session-board-column-1').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(guide).toBeVisible();
    await expect(guide).toHaveText(keys);
    await page.keyboard.press('7');
    await expect(column).toBeFocused();
    if (story === 'confirm-before-dropping') {
      await page.keyboard.press('Enter');
      await expect(guide).toHaveText('Enter to drop in 7');
      await expect(column).toHaveAccessibleName(/Drop in column 7 to confirm/);
    }
    await expect(rack).toHaveAttribute('data-cells', cells ?? '');
    await expect(rack).toBeInViewport({ ratio: 1 });
    expect(await rack.boundingBox()).toEqual(before);
    expect((await column.boundingBox())?.width).toBeGreaterThanOrEqual(24);
    await page.keyboard.press('Shift+Tab');
    await expect(guide).toBeHidden();
    expect(await rack.boundingBox()).toEqual(before);
  });
}

async function openPopOutDefense(page: Page) {
  await page.goto(
    '/iframe.html?id=screens-games-connect-four-variants--pop-out-defense&viewMode=story&globals=motion:reduced'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true',
    { timeout: 15_000 }
  );
  await expect(
    page.getByText(/If they pop column 4 now, you win the round/)
  ).toBeVisible();
}

async function useLargeText(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });
}

for (const size of ['100%', '200%'] as const) {
  test.describe(`Connect Four at ${size} text`, () => {
    test.beforeEach(async ({ page }) => {
      if (size === '200%') await useLargeText(page);
    });
    test('storybook integration: Pop Out shows the full defense alongside usable move tools in landscape', async ({
      page,
    }) => {
      await checkDefenseTools(page);
    });
    test('storybook integration: Connect Four practice keeps each endgame option and undo in view', async ({
      page,
    }) => {
      await checkEndgameOptions(page, size);
    });
    test('storybook integration: Pop Out practice distinguishes all nine estimates before a winning pop', async ({
      page,
    }) => {
      await checkWinningPop(page);
    });
  });
}

async function checkDefenseTools(page: Page) {
  await page.setViewportSize({ width: 568, height: 320 });
  await openPopOutDefense(page);
  const advice = page.getByText(/If they pop column 4 now, you win the round/);
  const pop = page.getByRole('button', { name: 'Pop bottom', exact: true });
  const drop = page.getByRole('button', { name: 'Drop disc', exact: true });
  const column = page.getByTestId('game-session-board-column-2');
  for (const width of [568, 480]) {
    await page.setViewportSize({ width, height: 320 });
    await expect(advice).toBeInViewport({ ratio: 1 });
    await expect(drop).toBeInViewport({ ratio: 1 });
    await expect(pop).toBeInViewport({ ratio: 1 });
    await drop.tap();
    await expect(column).not.toHaveAccessibleName(/Suggested move/);
    await pop.tap();
    await expect(column).toHaveAccessibleName(
      /Suggested move.*Pop bottom disc from column 2/
    );
  }
}

test('storybook integration: Pop Out keeps both move tools clear of the rack through rotation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await openPopOutDefense(page);
  const rack = page.getByTestId('game-session-board');
  const cells = await rack.getAttribute('data-cells');
  for (const [width, height] of [
    [320, 454],
    [432, 320],
    [480, 320],
    [568, 320],
    [844, 390],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const name of ['Drop disc', 'Pop bottom']) {
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect
        .poll(() =>
          button.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const board = document
              .querySelector('[data-game-surface="connect-four"]')
              ?.getBoundingClientRect();
            return (
              board !== undefined &&
              box.width >= 44 &&
              box.height >= 44 &&
              (box.top >= board.bottom ||
                box.left >= board.right ||
                box.right <= board.left)
            );
          })
        )
        .toBe(true);
      await button.tap();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(rack).toHaveAttribute('data-cells', cells ?? '');
    }
  }
});

for (const action of ['drop', 'pop'] as const) {
  test(`storybook integration: a second tap confirms the revised ${action} on a short phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    if (action === 'drop') await openBoard(page, 'confirm-before-dropping');
    else {
      await page.goto(
        '/iframe.html?id=screens-games-connect-four-variants--confirm-pop&viewMode=story&globals=motion:reduced'
      );
      await expect(
        page.getByTestId('game-session-board-column-4')
      ).toHaveAccessibleName(/Pop bottom disc from column 4 to confirm/);
    }
    const rack = page.getByTestId('game-session-board');
    const caption = page.getByTestId('game-session-board-rack-caption');
    const column = page.getByTestId('game-session-board-column-1');
    const initial = await rack.boundingBox();
    const cells = await rack.getAttribute('data-cells');
    if (action === 'drop')
      await page.getByTestId('game-session-board-column-4').tap();
    await column.tap();
    await expect(caption).toBeVisible();
    await expect(caption).toHaveText('Select 1 again to ' + action);
    await expect(caption).toBeInViewport({ ratio: 1 });
    await expect(rack).toHaveAccessibleDescription(
      `Select column 1 again to ${action} Enter or Space to confirm. Choose another column to change your selection.`
    );
    await expect(rack).toHaveAttribute('data-cells', cells ?? '');
    expect(await rack.boundingBox()).toEqual(initial);
    await column.tap();
    await expect(rack).not.toHaveAttribute('data-cells', cells ?? '');
    await expect(page.getByTestId('game-session-board-cell-0')).toHaveAttribute(
      'data-disc',
      action === 'pop' ? '0' : '2'
    );
    await expect(page.getByTestId('game-session-board-cell-3')).toHaveAttribute(
      'data-disc',
      '1'
    );
  });
}

// regression: connect-four-evidence-waits-for-spectator-enable
test('storybook integration: connect-four spectator native touch remains inert', async ({
  page,
}) => {
  await openBoard(page, 'watching');
  const board = page.getByTestId('game-session-board');
  const before = await board.getAttribute('data-cells');
  await touchSpectatorColumn(page);
  await expect(board).toHaveAttribute('data-cells', before ?? '');
});

test('storybook integration: connect-four Moves keeps the latest rack read-only until Back', async ({
  page,
}) => {
  await openBoard(page, 'drop-a-disc');
  const rack = page.getByTestId('game-session-board');
  const before = await rack.getAttribute('data-cells');
  await page.getByTestId('board-moves').click();
  await page.getByTestId('game-session-review-move-1').click();
  const first = page.getByTestId('game-session-board-column-1');
  const last = page.getByTestId('game-session-board-column-7');
  await expect(last).toHaveAttribute('aria-disabled', 'true');
  await first.focus();
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await last.dispatchEvent('click', { detail: 0 });
  await touchSpectatorColumn(page);
  await expect(rack).toHaveAttribute('data-cells', before ?? '');
  await page.getByTestId('game-session-back-to-live').click();
  await last.press('Enter');
  await expect(page.getByTestId('game-session-board-cell-6')).toHaveAttribute(
    'data-disc',
    '1'
  );
});

async function checkEndgameOptions(page: Page, size: '100%' | '200%') {
  await page.goto(
    '/iframe.html?id=screens-games-connect-four-variants--save-the-draw&viewMode=story&globals=motion:reduced'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true',
    { timeout: 15_000 }
  );
  const advice = page.getByText('Drop in column 2 to secure a draw.');
  const outcomes = page.getByText(
    'With best play · Column 2 draws · Column 5 loses'
  );
  const rack = page.getByTestId('rematch-board');
  const cells = await rack.getAttribute('data-cells');
  const undo = page.getByTestId('rematch-undo');
  const show = page.getByTestId('rematch-hint');
  const restart = page.getByTestId('rematch-restart');
  for (const [width, height, scale, column, landing] of [
    [320, 454, '100%', 2, 28],
    [320, 454, '200%', 5, 58],
    [480, 320, '200%', 2, 28],
    [390, 844, '100%', 5, 58],
  ] as const) {
    if (scale !== size) continue;
    await page.setViewportSize({ width, height });
    for (const item of [advice, outcomes, show, undo, restart, rack]) {
      await expect(item).toBeInViewport({ ratio: 1 });
    }
    await expect
      .poll(() => rack.evaluate((el) => el.clientWidth))
      .toBeGreaterThanOrEqual(144);
    const cell = page.getByTestId(`rematch-board-cell-${landing}`);
    await expect(cell).toHaveAttribute('data-disc', '0');
    await page.getByTestId(`rematch-board-column-${column}`).tap();
    await expect(cell).toHaveAttribute('data-disc', '1');
    await expect(undo).toBeInViewport({ ratio: 1 });
    await undo.tap();
    await expect(rack).toHaveAttribute('data-cells', cells ?? '');
    await page.getByTestId('rematch-clue').tap();
    await expect(page.getByText(/You can hold a draw/)).toBeInViewport({
      ratio: 1,
    });
    await show.tap();
    await expect(outcomes).toBeInViewport({ ratio: 1 });
  }
}

async function showPracticeEstimates(
  page: Page,
  story: 'retry-pop' | 'fresh-practice'
) {
  await page.goto(
    `/iframe.html?id=screens-games-connect-four-variants--${story}&viewMode=story&globals=motion:reduced`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true',
    { timeout: 15_000 }
  );
  const show = page.getByTestId('rematch-hint');
  if (!(await show.isVisible()))
    await page.getByTestId('game-command-more').tap();
  await show.tap();
}

for (const [story, exit, hint] of [
  ['retry-pop', 'Replay', /Pop the bottom disc in column 4 to win/],
  ['fresh-practice', 'Done', /Try column 4/],
] as const) {
  test(`storybook integration: Connect Four practice keeps ${exit} and the hint separate at 200% in landscape`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await useLargeText(page);
    await showPracticeEstimates(page, story);
    const intro = page.locator('[data-screen-intro]');
    const advice = page.getByText(hint);
    const estimates = page.getByRole('group', { name: 'Move estimates' });
    const leave = page.getByTestId('rematch-exit');
    await expect(leave).toHaveAccessibleName(exit);
    for (const [width, height] of [
      [568, 320],
      [844, 390],
      [550, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(leave).toBeInViewport({ ratio: 1 });
      if (exit === 'Replay')
        await expect(page.getByText(/From move 13/)).toBeInViewport({
          ratio: 1,
        });
      await expect(advice).toBeInViewport({ ratio: 1 });
      await expect(estimates).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => {
          const header = await intro.boundingBox();
          const message = await advice.boundingBox();
          return (
            header !== null &&
            message !== null &&
            header.y + header.height <= message.y
          );
        })
        .toBe(true);
    }
  });
}

async function checkWinningPop(page: Page) {
  await showPracticeEstimates(page, 'retry-pop');
  const estimates = page.getByRole('group', { name: 'Move estimates' });
  const board = page.getByTestId('rematch-board');
  await expect(estimates.getByRole('meter')).toHaveCount(9);
  for (const [width, height] of [
    [320, 454],
    [480, 320],
    [320, 454],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(estimates).toBeInViewport({ ratio: 1 });
    await expect(board).toBeInViewport({ ratio: 1 });
    await expect(estimates.getByText('Drop 4')).toBeInViewport({ ratio: 1 });
    await expect(estimates.getByText('Pop 4')).toBeInViewport({ ratio: 1 });
  }
  await expect(
    estimates.getByRole('meter', { name: 'Drop in column 4' })
  ).toHaveAttribute('aria-valuetext', /Estimate/);
  await expect(
    estimates.getByRole('meter', { name: 'Pop column 4' })
  ).toHaveAttribute('aria-valuetext', 'Win · 100/100');
  await expect(board).toHaveAttribute('data-pop-mode', 'true');
  await page.getByTestId('rematch-board-column-4').tap();
  await expect(page.getByText(/You win because you popped/)).toBeInViewport({
    ratio: 1,
  });
}

test('storybook integration: connect-four confirming a different column requires a second selection', async ({
  page,
}) => {
  await openBoard(page, 'confirm-before-dropping');
  const rack = page.getByTestId('game-session-board');
  const before = await rack.getAttribute('data-cells');
  await page.getByTestId('game-session-board-column-2').tap();
  const column = page.getByTestId('game-session-board-column-3');
  await column.tap();
  await expect(column).toHaveAccessibleName(/Drop in column 3 to confirm/);
  await expect(rack).toHaveAttribute('data-cells', before ?? '');
  await column.press('Enter');
  await expect(page.getByTestId('game-session-board-cell-2')).toHaveAttribute(
    'data-disc',
    '2'
  );
});
