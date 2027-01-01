import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { expectQuoridorStoryPasses } from '../quoridor-overhaul/evidence';

async function tapWallGap(
  page: Page,
  touch: boolean,
  anchor: 'd6' | 'e5' | 'c2' = 'd6'
) {
  const square = (cell: string) =>
    page.getByTestId(`practice-board-action-${cell}`);
  await square(anchor).scrollIntoViewIfNeeded();
  const lower = await square(anchor).boundingBox();
  const upper = await square(
    { d6: 'd7', e5: 'e6', c2: 'c3' }[anchor]
  ).boundingBox();
  if (!lower || !upper)
    throw new Error(`The wall gap above ${anchor} must be visible`);
  const x = lower.x + lower.width * 0.75;
  const y = (upper.y + upper.height + lower.y) / 2;
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function placePreviewedWall(page: Page, touch: boolean) {
  const place = page.getByTestId('practice-board-wall-commit');
  await expect(place).toBeInViewport({ ratio: 1 });
  if (touch) await place.tap();
  else await place.click();
}

test('storybook integration: Quoridor wall lesson story places the wall', async ({
  page,
}) => {
  await expectQuoridorStoryPasses(
    page,
    'screens-game-home-how-to-play--place-a-wall'
  );
  await expect(page.getByTestId('practice-next')).toBeEnabled();
});

for (const [mode, goal] of [
  ['quoridor', 'Move to e9'],
  ['quoridor-hill', 'star on e5'],
] as const) {
  const touch = mode === 'quoridor-hill';
  test.describe(mode, () => {
    test.use({
      hasTouch: touch,
      viewport: touch
        ? { width: 390, height: 844 }
        : { width: 1080, height: 1000 },
    });
    test('storybook integration: Quoridor wall lesson advances after a direct placement and retry', async ({
      page,
    }, info) => {
      await page.goto(
        `/iframe.html?id=screens-game-home-how-to-play--first-move&args=gameId:${mode}&viewMode=story`
      );
      const ui = (id: string) => page.getByTestId(`practice-${id}`);
      const next = ui('next');
      const prompt = ui('prompt');
      const d6 = ui('board-action-d6');
      const e6 = ui('board-action-e6');
      await ui('board-action-e2').click();
      await next.click();
      await expect(prompt).toContainText('gap above the right half of d6');
      await page.getByTestId('practice-board-coordinates').press('Enter');
      await page.getByTestId('practice-board-mode-h').press('Enter');
      await page.getByTestId('practice-board-action-d6h').press('Enter');
      await expect(next).toHaveCount(0);
      await ui('retry').click();
      if (
        await page
          .getByRole('button', { name: 'Done', exact: true })
          .isVisible()
      )
        await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(d6).not.toHaveAttribute('data-preview-edge-top', 'true');
      await expect(d6).not.toHaveAttribute('data-edge-top', 'true');
      await tapWallGap(page, touch);
      await expect(d6).not.toHaveAttribute('data-edge-top', 'true');
      await placePreviewedWall(page, touch);
      await expect(d6).toHaveAttribute('data-edge-top', 'true');
      await expect(e6).toHaveAttribute('data-edge-top', 'true');
      await expect(prompt).toContainText('The wall blocks two crossings');
      await expect(next).toBeEnabled();
      await prompt.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`${mode}-placed.png`) });
      await next.click();
      await expect(prompt).toContainText(goal);
      await page.screenshot({ path: info.outputPath(`${mode}-next.png`) });
    });
  });
}

async function routeFrame(route: Locator) {
  const button = await route.boundingBox();
  if (!button) throw new Error('Expected a visible route');
  const text = await route.locator('[data-button-label]').evaluate((label) => {
    const range = document.createRange();
    range.selectNodeContents(label);
    const { left, right, top, height } = range.getBoundingClientRect();
    return { left, right, top, height };
  });
  expect(text.left).toBeGreaterThanOrEqual(button.x);
  expect(text.right).toBeLessThanOrEqual(button.x + button.width);
  return { button, left: text.left, top: text.top, height: text.height };
}

test('Classic route analysis keeps the lesson explanation clear of the desktop controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    '/iframe.html?id=screens-game-home-how-to-play--first-move&args=gameId:quoridor&viewMode=story'
  );
  await page.getByTestId('practice-syllabus').click();
  await page.getByTestId('practice-lesson-7').click();
  await page.getByTestId('compare-routes').click();
  await page.getByTestId('route-1').click();
  await expect(page.getByTestId('route-details')).toBeHidden();
  await expect(page.getByTestId('route-chart')).toBeVisible();
  const route = page.getByTestId('route-1');
  const before = await routeFrame(route);
  const anchor = await page
    .getByTestId('practice-board-action-e5')
    .boundingBox();
  const above = await page
    .getByTestId('practice-board-action-e6')
    .boundingBox();
  if (!anchor || !above) throw new Error('Missing wall gap');
  await page.mouse.move(
    anchor.x + anchor.width * 0.75,
    (anchor.y + above.y + above.height) / 2
  );
  await page.mouse.down();
  await expect(route).toContainText('6→8');
  const explanation = page.getByTestId('practice-explanation');
  await expect(explanation).toHaveCount(0);
  const comparison = await routeFrame(route);
  const controls = await page
    .locator('[data-game-slot="controls"]')
    .boundingBox();
  if (!controls) throw new Error('Expected the lesson panel');
  expect(comparison).toEqual(before);
  expect(comparison.button.x + comparison.button.width).toBeLessThanOrEqual(
    controls.x
  );
  await page.mouse.up();
  await placePreviewedWall(page, false);
  await expect(page.getByTestId('practice-next')).toBeEnabled();
  await page
    .locator('#storybook-root')
    .evaluate((root) =>
      root.dispatchEvent(new CustomEvent('advance-story-time', { detail: 600 }))
    );
  await expect(page.getByTestId('practice-complete-dialog')).toHaveCount(0);
  await page.getByTestId('practice-details').click();
  await expect(explanation).toBeInViewport({ ratio: 1 });
});

async function compareNorth(page: Page, hint?: 'show-hint') {
  await page.goto(
    '/iframe.html?id=screens-game-home-how-to-play--first-move&args=gameId:quoridor-hill&viewMode=story'
  );
  await page.getByTestId('practice-syllabus').tap();
  await page.getByTestId('practice-lesson-7').tap();
  if (hint) await page.getByTestId('practice-hint').tap();
  await page.getByTestId('compare-routes').tap();
  await page.getByTestId('route-2').tap();
}

test.describe('compact route details', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('a rotation that removes Details returns focus to the selected route', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await compareNorth(page);
    await tapWallGap(page, true, 'e5');
    const details = page.getByTestId('route-details');
    await details.tap();
    await expect(
      page.getByRole('dialog', { name: 'Route details' })
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(details).toBeHidden();
    await page.keyboard.press('Escape');
    const selected = page.getByTestId('route-2');
    await expect(selected).toBeFocused();
    await expect(selected).toContainText('2→6');
    await expect(page.getByTestId('practice-board-wall-commit')).toBeEnabled();
  });

  test('the standing and chart open without changing the proposed wall', async ({
    page,
  }) => {
    await compareNorth(page);
    await tapWallGap(page, true, 'e5');
    const details = page.getByTestId('route-details');
    const chart = page.getByTestId('route-chart');
    await expect(chart).toBeHidden();
    for (const seat of [0, 1, 2, 3]) {
      await expect(page.getByTestId(`route-${seat}`)).toBeInViewport({
        ratio: 1,
      });
    }
    await expect(details).toBeInViewport({ ratio: 1 });
    await details.tap();
    const sheet = page.getByRole('dialog', { name: 'Route details' });
    await expect(sheet).toContainText(
      'North green triangle distance 2 now, 6 with this wall'
    );
    await expect(sheet).toContainText('Before this wall, North green triangle');
    await expect(chart).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(details).toBeFocused();
    await expect(page.getByTestId('route-2')).toContainText('2→6');
    await details.press('Enter');
    await sheet.getByRole('button', { name: 'Done' }).tap();
    await expect(details).toBeFocused();
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
    await placePreviewedWall(page, true);
    await expect(page.getByTestId('practice-next')).toBeEnabled();
  });
});

test.describe('compact wall controls', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('a two-digit forecast stays on the same line in Four Player', async ({
    page,
  }) => {
    await page.goto(
      '/iframe.html?id=screens-game-home-how-to-play--first-move&args=gameId:quoridor-four&viewMode=story'
    );
    await page.getByTestId('practice-syllabus').tap();
    await page.getByTestId('practice-lesson-8').tap();
    await page.getByTestId('compare-routes').tap();
    const west = page.getByTestId('route-1');
    await west.tap();
    await expect(west).toHaveAccessibleName('West gold diamond distance 10');
    const before = await routeFrame(west);
    await tapWallGap(page, true, 'c2');
    await expect(west).toContainText('10→12');
    await expect(west).toHaveAccessibleName(
      'West gold diamond distance 10 now, 12 with this wall'
    );
    expect(await routeFrame(west)).toEqual(before);
  });

  test('a short route lesson keeps every wall action beside the board', async ({
    page,
  }) => {
    await compareNorth(page);
    const wall = (action: string) =>
      page.getByTestId(`practice-board-wall-${action}`);
    await tapWallGap(page, true, 'e5');
    await expect(page.getByTestId('route-2')).toContainText('2→6');
    const board = await page.locator('[data-quoridor-surface]').boundingBox();
    if (!board) throw new Error('Expected the lesson board');
    for (const action of ['rotate', 'cancel', 'commit']) {
      await expect(wall(action)).toBeInViewport({ ratio: 1 });
      const control = await wall(action).boundingBox();
      if (!control) throw new Error(`Expected the ${action} action`);
      expect(control.x).toBeGreaterThanOrEqual(board.x + board.width);
      expect(control.width).toBeGreaterThanOrEqual(44);
      expect(control.height).toBeGreaterThanOrEqual(44);
    }
    await wall('rotate').tap();
    await expect(page.getByTestId('practice-board-action-e5')).toHaveAttribute(
      'data-preview-edge-right',
      'true'
    );
    await wall('cancel').tap();
    await expect(wall('commit')).toHaveCount(0);
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
    await tapWallGap(page, true, 'e5');
    await placePreviewedWall(page, true);
    await expect(page.getByTestId('practice-next')).toBeEnabled();
  });
});

test.describe('lesson coordinates and routes', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('the coordinate picker and route sheet preserve the same unplayed wall', async ({
    page,
  }) => {
    await compareNorth(page);
    const board = (id: string) => page.getByTestId('practice-board-' + id);
    await board('coordinates').tap();
    await board('mode-h').tap();
    const target = board('precise-target');
    await expect(target).toBeInViewport({ ratio: 1 });
    expect((await target.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    await target.tap();
    await page.getByRole('searchbox').fill('e5');
    await board('precise-e5').tap();
    const routes = page.getByTestId('compare-routes');
    await expect(routes).toContainText('2→6');
    await routes.tap();
    const north = page.getByTestId('route-2');
    await expect(north).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('show-route').tap();
    await expect(board('wall-commit')).toBeEnabled();
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await expect(board('wall-rotate')).toBeFocused();
    await expect(north).toHaveAttribute('aria-pressed', 'true');
    await expect(north).toContainText('2→6');
    await expect(board('action-e5h')).toHaveAttribute(
      'data-preview-edge-top',
      'true'
    );
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
    await placePreviewedWall(page, true);
    await expect(page.getByTestId('practice-next')).toBeEnabled();
  });
});

test.describe('guided lesson coordinates', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('closing the guide keeps the planned wall and cancelling it keeps the clue', async ({
    page,
  }) => {
    await compareNorth(page, 'show-hint');
    const board = (id: string) => page.getByTestId('practice-board-' + id);
    await board('coordinates').tap();
    await board('mode-h').tap();
    await expect(board('precise-target')).toBeInViewport({ ratio: 1 });
    await board('action-e5h').tap();
    const routes = page.getByTestId('compare-routes');
    const dialog = page.getByRole('dialog', { name: 'Compare routes' });
    await routes.tap();
    await expect(dialog).toContainText('Use the upright wall beside d6');
    await expect(dialog.getByTestId('trial-example')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(routes).toBeFocused();
    await expect(routes).toContainText('2→6');
    await expect(board('wall-commit')).toBeEnabled();
    await board('wall-cancel').tap();
    await expect(board('wall-commit')).toHaveCount(0);
    await routes.tap();
    await expect(dialog).toContainText('Use the upright wall beside d6');
    await expect(dialog.getByTestId('route-2')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.getByTestId('show-route').tap();
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await expect(board('coordinates')).toBeFocused();
    await expect(page.getByTestId('route-2')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
  });
});

test.describe('landscape lesson commands', () => {
  test.use({ hasTouch: true, viewport: { width: 568, height: 320 } });
  test('previewing a wall keeps the full command row below the last rank', async ({
    page,
  }) => {
    await compareNorth(page);
    const row = page.locator('[data-quoridor-turn]');
    const coordinates = page.getByTestId('practice-board-coordinates');
    const initial = await row.boundingBox();
    const trigger = await coordinates.boundingBox();
    const square = await page
      .getByTestId('practice-board-action-e1')
      .boundingBox();
    if (!initial || !trigger || !square)
      throw new Error('Missing lesson board');
    expect(square.width).toBeGreaterThanOrEqual(24);
    expect(square.height).toBeGreaterThanOrEqual(24);
    expect(initial.y).toBeGreaterThanOrEqual(square.y + square.height);
    expect(trigger.height).toBeGreaterThanOrEqual(44);
    await expect(coordinates).toBeInViewport({ ratio: 1 });
    await tapWallGap(page, true, 'e5');
    const cancel = page.getByTestId('practice-board-wall-cancel');
    await expect(cancel).toBeInViewport({ ratio: 1 });
    expect(await row.boundingBox()).toEqual(initial);
    expect((await cancel.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await cancel.tap();
    await page.touchscreen.tap(
      trigger.x + trigger.width / 2,
      trigger.y + trigger.height - 1
    );
    await expect(page.getByTestId('practice-board-mode-h')).toBeVisible();
  });
});

test.describe('landscape lesson coordinates', () => {
  test.use({ hasTouch: true, viewport: { width: 568, height: 320 } });
  test('the coordinate board leaves the guide and picker unobstructed', async ({
    page,
  }) => {
    await page.goto(
      '/iframe.html?id=screens-game-home-how-to-play--first-move&args=gameId:quoridor&viewMode=story'
    );
    await page.getByTestId('practice-syllabus').tap();
    await page.getByTestId('practice-lesson-7').tap();
    const board = (id: string) => page.getByTestId('practice-board-' + id);
    await board('coordinates').tap();
    const surface = page.locator('[data-quoridor-surface]');
    const bounds = await surface.boundingBox();
    const guide = await page
      .locator('[data-game-slot="companion"]')
      .boundingBox();
    const picker = await board('precise-target').boundingBox();
    if (!bounds || !guide || !picker) throw new Error('Missing lesson panels');
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(guide.x);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(picker.y);
    expect(
      (await board('action-e1').boundingBox())?.height
    ).toBeGreaterThanOrEqual(24);
    await board('mode-h').tap();
    await board('action-e5h').tap();
    await expect(board('wall-commit')).toBeInViewport({ ratio: 1 });
    await expect(board('precise-target')).toBeInViewport({ ratio: 1 });
    expect(await surface.boundingBox()).toEqual(bounds);
  });
});

test.describe('touch wall release', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('a winning gap release cannot click through to the next lesson', async ({
    page,
  }) => {
    await compareNorth(page);
    const get = (id: string) =>
      page.getByTestId('practice-board-action-' + id).boundingBox();
    const bottom = await get('e5');
    const top = await get('e6');
    const route = page.getByTestId('route-2');
    const before = await routeFrame(route);
    if (!bottom || !top) throw new Error('Missing lesson gap');
    const cdp = await page.context().newCDPSession(page);

    const x = bottom.x + bottom.width * 0.75;
    const y = (bottom.y + top.y + top.height) / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y, id: 1 }],
    });
    await expect(route).toContainText('2→6');
    expect(await routeFrame(route)).toEqual(before);
    expect(await get('e5')).toEqual(bottom);
    expect(await get('e6')).toEqual(top);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
    await placePreviewedWall(page, true);
    await expect(page.getByTestId('practice-next')).toBeEnabled();
    await page.getByTestId('practice-next').tap();
    await expect(page.getByTestId('practice-prompt')).toContainText(
      'A rival can win'
    );
  });
});
