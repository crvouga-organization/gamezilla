import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../../../../storybook/browser-test';
import { logEvidence } from '../summary';

test.use({
  video: { mode: 'retain-on-failure', size: { width: 1440, height: 900 } },
});

async function open(page: Page, story: string, globals = 'motion:system') {
  await page.goto(`/iframe.html?id=${story}&viewMode=story&globals=${globals}`);
  const arena = page.getByTestId('game-session-board-arena');
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  return arena;
}

for (const [story, globals] of [
  ['riding', 'spaceGame:light-cycles;spaceViewpoint:guestHostOffline'],
  ['reconnecting', 'motion:system'],
] as const) {
  test(`storybook integration: light-cycles reconnect notice leaves the arena visible on phones (${story})`, async ({
    page,
  }) => {
    const arena = await open(
      page,
      `screens-games-light-cycles-stage--${story}`,
      globals
    );
    const notice = arena
      .getByTestId('game-session-board-arena-overlay')
      .locator(':scope > *');
    const drawing = arena.getByTestId('game-session-board-arena-drawing');
    await expect(arena).toHaveAttribute('data-interactive', 'false');
    await expect(notice).toContainText('Reconnecting');
    await expect(notice).toContainText('Steering');
    for (const [width, height] of [
      [568, 320],
      [480, 320],
      [320, 454],
      [320, 568],
      [360, 640],
      [390, 844],
      [844, 390],
      [932, 430],
    ] as const) {
      await test.step(`${width}×${height}`, async () => {
        await page.setViewportSize({ width, height });
        await expect(notice).toBeInViewport({ ratio: 1 });
        await expect(drawing).toBeInViewport({ ratio: 0.998 });
        const board = await drawing.boundingBox();
        const label = await notice.boundingBox();
        if (!board || !label)
          throw new Error('Missing drawing or reconnect notice');
        expect(
          label.y >= board.y + board.height - 1 ||
            label.x >= board.x + board.width - 1
        ).toBe(true);
      });
    }
  });
}

async function record(arena: Locator, info: TestInfo, name: string) {
  const rect = await arena.boundingBox();
  expect(rect).toBeTruthy();
  logEvidence('CROP', { test: info.title, name, rect });
  await arena.screenshot({ path: info.outputPath(`${name}.png`) });
}

async function box(arena: Locator) {
  return arena
    .locator('svg')
    .first()
    .evaluate((element) => {
      if (!(element instanceof SVGSVGElement))
        throw new Error('Missing drawing');
      const { x, y, width, height } = element.viewBox.baseVal;
      return { x, y, width, height };
    });
}

async function watcher(page: Page, info: TestInfo) {
  const arena = await open(
    page,
    'screens-games-light-cycles-stage-variants--quad-watching'
  );
  await expect(arena).toHaveAttribute('data-follow', 'arena');
  await record(arena, info, 'fitted');
  return arena;
}

async function riderPoint(arena: Locator, seat: number) {
  const rect = await arena
    .getByTestId(`game-session-board-arena-rider-${seat}`)
    .boundingBox();
  if (!rect) throw new Error('Missing rider');
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

test('light-cycles board inspection desktop click keyboard and fit', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const arena = await watcher(page, info);
  const fitted = await box(arena);
  for (const seat of [0, 1, 2, 3]) {
    const rider = arena.getByRole('button', { pressed: false }).nth(seat);
    await expect(rider).toHaveAttribute('data-rider', String(seat));
    const point = await riderPoint(arena, seat);
    await page.mouse.click(point.x, point.y);
    await expect(arena).toHaveAttribute('data-follow', String(seat));
    await record(arena, info, `following-${seat}`);
    await arena
      .getByTestId(`game-session-board-arena-rider-${seat}`)
      .press('Enter');
    await expect(arena).toHaveAttribute('data-follow', 'arena');
  }
  expect(await box(arena)).toEqual(fitted);
});

test('light-cycles board inspection phone tap follow and fit', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const arena = await watcher(page, info);
  const fitted = await box(arena);
  const cdp = await page.context().newCDPSession(page);
  const tap = async () => {
    const point = await riderPoint(arena, 0);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ id: 1, ...point }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  };
  await tap();
  await expect(arena).toHaveAttribute('data-follow', '0');
  await record(arena, info, 'following');
  await tap();
  await expect(arena).toHaveAttribute('data-follow', 'arena');
  expect(await box(arena)).toEqual(fitted);
  await cdp.detach();
});

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`light-cycles board steering confirmation ${motion}`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.setViewportSize({ width: 1440, height: 900 });
    const arena = await open(
      page,
      'screens-games-light-cycles-stage--queued-turn'
    );
    await record(arena, info, 'before-drag');
    const rect = await arena.boundingBox();
    if (!rect) throw new Error('Missing riding surface');
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2 - 30,
      { steps: 8 }
    );
    await page.mouse.up();
    const preview = arena.locator('[data-turn-preview="up"]');
    await expect(preview).toBeVisible();
    const animation = await preview.evaluate(
      (el) => getComputedStyle(el).animationName
    );
    expect(animation === 'none').toBe(motion === 'reduce');
    await expect(arena).toHaveAttribute('data-follow', 'arena');
    await record(arena, info, 'after-drag');
    await arena.press('ArrowRight');
    await expect(preview).toBeVisible();
    await arena.press('ArrowRight');
    await expect(preview).toBeVisible();
    await page.locator('#storybook-root').evaluate((root) => {
      root.dispatchEvent(
        new CustomEvent('advance-story-time', { detail: 1000 / 30 })
      );
    });
    await expect(
      arena.getByTestId('game-session-board-arena-rider-0')
    ).toHaveAttribute('data-heading', 'up');
    await expect(arena.locator('[data-turn-preview="right"]')).toBeVisible();
    await record(arena, info, 'committed');
  });
}
