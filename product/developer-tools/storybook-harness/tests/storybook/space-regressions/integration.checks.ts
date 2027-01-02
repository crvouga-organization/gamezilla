import type { Locator } from '@playwright/test';
import sharp from 'sharp';
import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

// regression: hearts-trick-card-double-pip
test('screens-games-hearts-board--your-turn-to-play regression hearts-trick-card-double-pip', async ({
  page,
}) => {
  await verifyStoryScenario(
    page,
    'screens-games-hearts-board--your-turn-to-play',
    { width: 1280, height: 800, globals: {}, suffix: '' }
  );
});

// regression: hearts-unavailable-cards-louder-than-legal
test('screens-games-hearts-board--your-turn-to-play regression hearts-unavailable-cards-louder-than-legal', async ({
  page,
}) => {
  await verifyStoryScenario(
    page,
    'screens-games-hearts-board--your-turn-to-play',
    { width: 390, height: 844, globals: {}, suffix: '' }
  );
});

// regression: space-join-badge-above-title
test('screens-space-join--live regression space-join-badge-above-title', async ({
  page,
}) => {
  await verifyStoryScenario(page, 'screens-space-join--live', {
    width: 390,
    height: 844,
    globals: {},
    suffix: '',
  });
});

// regression: space-guest-title-moves-games-when-host-name-arrives
test('storybook integration: the games a guest sees hold still whatever the host is called', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=space-choosing--screen&viewMode=story&globals=theme:light;spaceViewpoint:guest'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  const title = page
    .locator('[data-component="SpaceLauncher"]')
    .getByRole('heading', { name: /is choosing a mode$/ });
  const modes = page.getByRole('region', { name: 'Play', exact: true });
  const tops: number[] = [];
  for (const name of [
    'The host',
    'bob',
    'EncouragingRhinoceros123',
    'W'.repeat(32),
  ]) {
    await title.locator('span').evaluate((words, text) => {
      const next = document.createElement('span');
      next.textContent = text;
      words.replaceWith(next);
    }, `${name} is choosing a mode`);
    const box = await modes.boundingBox();
    if (!box) throw new Error('Missing modes');
    tops.push(box.y);
    expect(
      await title.evaluate((node) => node.scrollWidth - node.clientWidth)
    ).toBeLessThanOrEqual(0);
  }
  expect(new Set(tops).size).toBe(1);
});

// regression: space-recovery-off-center
test('screens-space-stopped--long-content regression space-recovery-off-center', async ({
  page,
}) => {
  await verifyStoryScenario(page, 'screens-space-stopped--long-content', {
    width: 1280,
    height: 800,
    globals: {},
    suffix: '',
  });
});

test('storybook integration: Invite stays below the people list and returns focus without scrolling it', async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1440, 800],
  ] as const) {
    await verifyStoryScenario(page, 'screens-spaces-members--long-content', {
      width,
      height,
      globals: {},
      suffix: '',
    });
    const people = page.getByRole('dialog', { name: 'People in this space' });
    const list = people.getByRole('region', { name: 'People in this space' });
    const invite = people.getByRole('button', { name: 'Invite people' });
    await expect(list.getByText('You', { exact: true })).toBeInViewport();
    await expect(invite).toBeInViewport({ ratio: 1 });
    const action = await invite.boundingBox();
    const roster = await list.boundingBox();
    if (!action || !roster) throw new Error('Missing people or invitation');
    expect(action.height).toBeGreaterThanOrEqual(44);
    expect(roster.y + roster.height).toBeLessThanOrEqual(action.y);
    await invite.focus();
    await page.keyboard.press('Shift+Tab');
    const last = list.getByRole('button').last();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Tab');
    await expect(invite).toBeFocused();
    const position = await list.evaluate((el) => el.scrollTop);
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('dialog', { name: 'Invite people' })
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(invite).toBeFocused();
    expect(await list.evaluate((el) => el.scrollTop)).toBe(position);
  }
});

// regression: space-share-toast-covers-close
test('screens-spaces-share--added regression space-share-toast-covers-close', async ({
  page,
}, info) => {
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await verifyStoryScenario(page, 'screens-spaces-share--added', {
      width,
      height,
      globals: {},
      suffix: '',
    });
    const dialog = page.getByRole('dialog', { name: 'Invite people' });
    await expect(dialog.getByTestId('space-add-success')).toContainText(
      'morgan added'
    );
    await expect(page.getByRole('region', { name: 'Alerts' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click({
      trial: true,
    });
    await page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`sharing-alert-${width}x${height}.png`),
    });
  }
});

// regression: word-tiles-square-area-includes-axes
// regression: word-tiles-enlarged-edge-slivers
test('screens-games-word-tiles-board--four-player-match regression word-tiles-enlarged-edge-slivers', async ({
  page,
}) => {
  await verifyStoryScenario(
    page,
    'screens-games-word-tiles-board--four-player-match',
    { width: 390, height: 844, globals: {}, suffix: '' }
  );
});

// regression: word-tiles-puzzle-board-offset
test('screens-games-word-tiles-puzzle--reach-target regression word-tiles-puzzle-board-offset', async ({
  page,
}) => {
  await verifyStoryScenario(
    page,
    'screens-games-word-tiles-puzzle--reach-target',
    { width: 1280, height: 800, globals: {}, suffix: '' }
  );
});

// regression: chess-early-game-side-marks
test('screens-games-chess-board--early-game regression chess-early-game-side-marks', async ({
  page,
}) => {
  await verifyStoryScenario(page, 'screens-games-chess-board--early-game', {
    width: 390,
    height: 844,
    globals: {},
    suffix: '',
  });
});

// regression: quoridor-hill-camera-viewport
test('screens-games-quoridor-hill--four-player-round regression quoridor-hill-camera-viewport', async ({
  page,
}, info) => {
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await verifyStoryScenario(
      page,
      'screens-games-quoridor-hill--four-player-round',
      { width, height, globals: {}, suffix: '' }
    );
    await page.screenshot({ path: info.outputPath(`hill-round-${width}.png`) });
  }
});

async function expectCanvasBehind(region: Locator): Promise<void> {
  const paint = await region.evaluate((element) => {
    const painted: string[] = [];
    let node: Element | null = element;
    for (let depth = 0; depth < 512 && node; depth++) {
      if (node.matches('.themeHost')) break;
      const style = getComputedStyle(node);
      if (
        style.backgroundImage !== 'none' ||
        style.backgroundColor !== 'rgba(0, 0, 0, 0)'
      ) {
        painted.push(node.getAttribute('data-component') ?? node.tagName);
      }
      node = node.parentElement;
    }
    return painted;
  });
  expect(paint).toEqual([]);
}

// regression: space-canvas-restarts-in-content
// regression: flat-theme-check-leaves-theme-flat
test('screens-space-home--host-choosing regression space-canvas-restarts-in-content', async ({
  page,
}, info) => {
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await verifyStoryScenario(page, 'screens-space-home--host-choosing', {
      width,
      height,
      globals: {},
      suffix: '',
    });
    const launcher = page.locator('[data-component="SpaceLauncher"]');
    const actions = page.locator('[data-space-row="actions"]');
    await expectCanvasBehind(launcher);
    await expect(actions).toHaveAttribute('data-component', 'SpaceBar');
    await expect(actions).toHaveCSS('background-image', 'none');
    await expect(actions).toHaveCSS('box-shadow', 'none');

    const row = await launcher.boundingBox();
    if (!row) throw new Error('Missing space launcher');
    const wide = width === 1280;
    const left = wide ? Math.round(row.x) - 1 : 1;
    const top = Math.ceil(row.y) + 1;
    const shot = await page.screenshot({
      path: info.outputPath(`game-picker-canvas-${width}.png`),
      scale: 'css',
    });
    const pair = await sharp(shot)
      .extract({ left, top, width: wide ? 2 : 1, height: wide ? 1 : 2 })
      .removeAlpha()
      .raw()
      .toBuffer();
    for (const channel of [0, 1, 2]) {
      expect(
        Math.abs(pair.readUInt8(channel) - pair.readUInt8(channel + 3))
      ).toBeLessThanOrEqual(2);
    }
  }
});

test('screens-settings-index--default shares the viewport canvas on space-canvas-restarts-in-content', async ({
  page,
}) => {
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await verifyStoryScenario(page, 'screens-settings-index--default', {
      width,
      height,
      globals: {},
      suffix: '',
    });
    await expectCanvasBehind(page.locator('[data-screen="more"]'));
    if (width === 390)
      await expectCanvasBehind(
        page.locator('[data-component="ScreenBaseHeader"]')
      );
  }
});
