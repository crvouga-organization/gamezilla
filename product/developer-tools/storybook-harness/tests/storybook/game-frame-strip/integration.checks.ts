import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

test.use({ trace: 'retain-on-failure', hasTouch: true });

async function openNarrowPlay(page: Page) {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(
    '/iframe.html?id=screens-game-sessions-stage--your-turn&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

function measureLatestMove(latest: Element) {
  const record = latest.closest('[data-testid="game-session-record"]');
  const stage = document.querySelector('[data-game-board]');
  if (!record || !stage) throw new Error('Missing the moves line or board');
  const line = record.getBoundingClientRect();
  const move = latest.getBoundingClientRect();
  let seen = line;
  let node = latest.parentElement;
  for (let depth = 0; depth < 1_000; depth++) {
    if (!node || node === record) break;
    if (getComputedStyle(node).overflowX !== 'visible')
      seen = node.getBoundingClientRect();
    node = node.parentElement;
  }
  const style = getComputedStyle(latest);
  const inset = (radius: string) =>
    2 +
    Math.min(
      Number.parseFloat(radius) || 0,
      Math.min(move.width, move.height) / 2
    ) *
      (1 - Math.SQRT1_2);
  const topLeft = inset(style.borderTopLeftRadius);
  const topRight = inset(style.borderTopRightRadius);
  const bottomLeft = inset(style.borderBottomLeftRadius);
  const bottomRight = inset(style.borderBottomRightRadius);
  const corners: [number, number][] = [
    [move.left + topLeft, move.top + topLeft],
    [move.right - topRight, move.top + topRight],
    [move.left + bottomLeft, move.bottom - bottomLeft],
    [move.right - bottomRight, move.bottom - bottomRight],
  ];
  return {
    lineBottom: line.bottom,
    lineRight: line.right,
    stageTop: stage.getBoundingClientRect().top,
    moveLeft: move.left,
    moveRight: move.right,
    seenLeft: seen.left,
    seenRight: seen.right,
    corners,
  };
}

function uncoveredCorners(latest: Element, corners: [number, number][]) {
  return corners.flatMap(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    if (hit !== null && latest.contains(hit)) return [];
    return [
      `${x},${y}: ${hit === null ? 'nothing' : hit.outerHTML.slice(0, 200)}`,
    ];
  });
}

// regression: game-frame-move-strip-under-chevron
test('storybook integration: game frame 320 keeps its latest move whole in the menu without shifting the board', async ({
  page,
}) => {
  await openNarrowPlay(page);
  await expect(
    page.locator('[data-component="GameSessionPinned"]')
  ).toHaveCount(0);
  const board = page.locator('[data-game-board]');
  const before = await board.boundingBox();
  await expect(page.getByTestId('game-session-record')).toHaveCount(0);
  await page.getByTestId('board-moves').click();
  const moves = page
    .getByTestId('game-session-record')
    .locator('[data-testid^="game-session-review-move-"]');
  expect(await moves.count()).toBeGreaterThan(0);
  const latest = moves.last();
  await latest.scrollIntoViewIfNeeded();
  const edges = await latest.evaluate(measureLatestMove);
  const covered = await latest.evaluate(uncoveredCorners, edges.corners);
  expect(await board.boundingBox()).toEqual(before);
  expect(edges.moveLeft).toBeGreaterThanOrEqual(edges.seenLeft);
  expect(edges.moveRight).toBeLessThanOrEqual(edges.seenRight);
  expect(covered).toEqual([]);
  expect(edges.lineRight).toBeLessThanOrEqual(320);
});

test('four puzzle actions keep readable icons and labels on narrow boards', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(
    '/iframe.html?id=screens-games-numberlink-puzzle--fresh&viewMode=story'
  );
  await checkActions(
    page,
    page.locator('[data-component="BottomActionRow"] button:visible')
  );
});

test('standalone bottom actions use the same icon, label and spacing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=components-inputs-bottomactionbar--states&viewMode=story'
  );
  await checkActions(
    page,
    page
      .locator('[data-component="BottomActionBar"]')
      .first()
      .getByRole('button')
  );
});

async function checkActions(page: Page, buttons: Locator) {
  await page
    .locator('#storybook-root[data-story-ready="true"]')
    .waitFor({ state: 'attached' });
  await expect(buttons).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  const sizes = await buttons.evaluateAll((actions) =>
    actions.map((action) => {
      const icon = action.querySelector('svg');
      const label = action.querySelector('p');
      if (!icon || !label) throw new Error('Missing action icon or label');
      const glyph = icon.getBoundingClientRect();
      const text = label.getBoundingClientRect();
      return {
        width: action.getBoundingClientRect().width,
        icon: Math.min(glyph.width, glyph.height),
        gap: text.top - glyph.bottom,
        font: Number.parseFloat(getComputedStyle(label).fontSize),
        fits: label.scrollWidth <= label.clientWidth && text.height < 24,
      };
    })
  );
  const widths = sizes.map((size) => size.width);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  for (const size of sizes) {
    expect(size.icon).toBeGreaterThanOrEqual(28);
    expect(size.gap).toBeGreaterThanOrEqual(6);
    expect(size.font).toBeGreaterThanOrEqual(16);
    expect(size.fits).toBe(true);
  }
}
