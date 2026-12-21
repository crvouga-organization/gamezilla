// @io-wall-ok timers
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import {
  controlLabelOverflows,
  expectControlLabelsToFit,
} from '../geometry-check';

function trackControlLayout(page: Page) {
  return page.evaluateHandle(() => {
    function boxes() {
      return Array.from(
        document.querySelectorAll<HTMLElement>('button, .badge'),
        (el) =>
          [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight].join(
            ','
          )
      );
    }
    const before = boxes();
    let change: string[] | undefined;
    let stopped = false;
    async function sample() {
      for (let frame = 0; frame < 3600; frame++) {
        await new Promise(requestAnimationFrame);
        if (stopped) return;
        const now = boxes();
        if (
          now.length !== before.length ||
          now.some((box, index) => box !== before[index])
        ) {
          change = now;
          return;
        }
      }
      throw new Error('Layout tracking exceeded the frame budget');
    }
    const sampling = sample();
    return async () => {
      stopped = true;
      await sampling;
      return change ? { before, after: change } : null;
    };
  });
}

async function open(page: Page, id: string, globals = '') {
  await page.goto(`/iframe.html?id=${id}&viewMode=story&globals=${globals}`);
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
  await page.evaluate(() => document.fonts.ready);
}

test('storybook integration: narrow actions keep their places through loading and selection', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await open(page, 'components-inputs-button--narrow-actions');
  const controls = page.locator(
    '#storybook-root button, #storybook-root .badge'
  );
  const boxes = () =>
    controls.evaluateAll((items) =>
      items.map((item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return { x, y, width, height };
      })
    );
  const before = await boxes();
  const tracking = await trackControlLayout(page);
  expect(before.length).toBeGreaterThanOrEqual(8);
  await expectControlLabelsToFit(page);
  for (const busy of [true, false]) {
    await page.getByRole('button', { name: 'Toggle loading' }).click();
    await expect(
      page.locator('#storybook-root [aria-busy="true"]')
    ).toHaveCount(busy ? 4 : 0);
    for (const name of busy
      ? [
          'Saving changes to your preferences',
          'Sending your invitation to the team',
          'Publishing your changes',
          'Connecting…',
        ]
      : ['Save', 'Send', 'Publish', 'Continue with your Google account']) {
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }
    await expectControlLabelsToFit(page);
    expect(await boxes()).toEqual(before);
  }
  await page.getByRole('radio', { name: 'All participants' }).click();
  await expectControlLabelsToFit(page);
  expect(await boxes()).toEqual(before);
  expect(await tracking.evaluate((stop) => stop())).toBeNull();
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`storybook integration: profile request and share actions use whole labels at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, 'screens-friends-user--request-sent');
    const header = page.locator('[data-component="ProfileIdentity"]');
    for (const text of ['Request sent', 'Cancel request', 'Share']) {
      const label = header.getByText(text, { exact: true });
      await expect(label).toBeInViewport({ ratio: 1 });
      const lines = await label.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set(Array.from(range.getClientRects(), (rect) => rect.top))
          .size;
      });
      expect(lines, text).toBe(1);
    }
    await expectControlLabelsToFit(page);
  });
}

for (const story of [
  'screens-friends-user--stranger',
  'screens-friends-user--request-received',
  'screens-friends-user--friends',
  'screens-friends-user--blocked-by-me',
  'screens-games-word-tiles-board--your-turn',
  'screens-games-connect-four-board--your-turn',
  'screens-games-quoridor-hill--opening',
  'screens-games-sokoban-puzzle--in-progress',
  'screens-games-numberlink-puzzle--in-progress',
  'screens-shell-account-menu--open-long-identity',
  'templates-main-menu--states',
  'components-inputs-actionbar--states',
  'components-inputs-bottomactionbar--states',
  'components-inputs-select--states',
  'components-inputs-combobox--states',
]) {
  test(`storybook integration: complete control labels in ${story}`, async ({
    page,
  }) => {
    await open(page, story);
    for (const [width, height] of [
      [320, 568],
      [844, 390],
      [1024, 768],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
      await expectControlLabelsToFit(page);
    }
  });
}

for (const theme of ['light', 'dark']) {
  test(`storybook integration: player facts scroll separately from the player button in ${theme}`, async ({
    page,
  }) => {
    await open(page, 'product-game-frame-play--states', `theme:${theme}`);
    const chip = page
      .locator('[data-component="GamePlayerChip"]')
      .filter({ has: page.getByRole('button') })
      .filter({ has: page.locator('[class*="chipFacts"][tabindex="0"]') })
      .first();
    const action = chip.getByRole('button');
    await expect(action).toHaveAccessibleName(/Score/);
    await action.click({ position: { x: 12, y: 12 } });
    await expect(action).toBeFocused();
    await page.keyboard.press('Tab');
    const facts = chip.locator('[class*="chipFacts"]');
    await expect(facts).toBeFocused();
    await facts.click({ trial: true });
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(() => facts.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    await page.keyboard.press('Shift+Tab');
    await expect(action).toBeFocused();
  });
}

test('storybook integration: player facts stay reachable without resizing the player rail', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page, 'screens-games-word-tiles-board--your-turn');
  const board = page.locator('[data-game-surface="word-tiles"]').first();
  const rack = page.getByTestId('game-session-board-rack');
  await expect(board).toBeInViewport({ ratio: 1 });
  await expect(rack).toBeInViewport({ ratio: 1 });
  const bounds = await board.boundingBox();
  expect(bounds?.width).toBeGreaterThanOrEqual(308);
  expect(bounds?.height).toBeGreaterThanOrEqual(308);
  const count = page.getByText('7 tiles', { exact: true }).first();
  await expect(count).toBeInViewport({ ratio: 1 });
  const result = await count.evaluate((label) => {
    const chip = label.closest('[data-component="GamePlayerChip"]');
    const facts = label.closest('[class*="chipFacts"]');
    if (!chip || !facts) throw new Error('Missing player facts');
    const bounds = (el: Element) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    };
    const before = bounds(chip);
    label.textContent = 'AnUnusuallyLongPlayerStatusThatCannotBreakAtSpaces';
    facts.scrollLeft = facts.scrollWidth;
    return {
      before,
      after: bounds(chip),
      scroll: facts.scrollLeft,
    };
  });
  expect(result.after).toEqual(result.before);
  expect(result.scroll).toBeGreaterThan(0);
  expect(await board.boundingBox()).toEqual(bounds);
});

test('storybook integration: the label audit catches clipping inside and outside a control', async ({
  page,
}) => {
  await page.setContent(`
    <style>button {width: 150px; height: 50px; white-space: nowrap}</style>
    <button style="width: 32px">Overflowing action</button>
    <button><span style="display:block;width:20px;overflow:hidden"><span class="controlLabel">Inner cutoff</span></span></button>
    <button><span class="controlLabel" style="display:block;width:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Button ellipsis</span></button>
    <div style="overflow:clip;height:14px"><button>Parent cutoff</button></div>
    <div style="overflow:auto;width:72px"><button>Scrollable</button></div>
    <button><span class="controlLabel" style="visibility:hidden">Reserved</span>Visible</button>
    <span class="badge" style="display:inline-flex;max-width:48px"><span class="controlLabel" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Ellipsized badge label</span></span>
    <span class="badge" style="display:inline-flex;max-width:48px"><span class="controlLabel" style="overflow:hidden;white-space:nowrap">Hard clipped badge</span></span>
  `);
  expect(
    (await controlLabelOverflows(page)).map((issue) => issue.label)
  ).toEqual([
    'Overflowing action',
    'Inner cutoff',
    'Button ellipsis',
    'Parent cutoff',
    'Hard clipped badge',
  ]);
});

test('storybook integration: a temporary resize after input fails the stability check', async ({
  page,
}) => {
  await page.setContent('<button>Change</button>');
  await page.evaluate(() => {
    const button = document.querySelector('button');
    if (!button) throw new Error('Missing test control');
    const restore = () => {
      button.style.width = '';
    };
    button.addEventListener('click', () => {
      button.style.width = '180px';
      requestAnimationFrame(restore);
    });
  });
  const tracking = await trackControlLayout(page);
  await page.getByRole('button').click();
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  expect(await tracking.evaluate((stop) => stop())).not.toBeNull();
});

test('storybook integration: a tall account menu stays inside the host and exposes the last row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page, 'screens-shell-account-menu--open-long-identity');
  const panel = page.locator('[data-component="FloatingMenuPanel"]');
  await expect(panel).toBeInViewport({ ratio: 1 });
  const last = panel.getByRole('menuitem').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(
    await panel.evaluate((el) => el.scrollWidth - el.clientWidth)
  ).toBeLessThanOrEqual(1);
});
