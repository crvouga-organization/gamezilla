// @io-wall-ok timers
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function observeBoard(page: Page, story: string, selector: string) {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await expect(page.locator(selector)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await paint(page);
  return startSampling(page, selector);
}

function startSampling(page: Page, selector: string) {
  return page.evaluateHandle((target) => {
    const measure = () => {
      const box = document.querySelector(target)?.getBoundingClientRect();
      return box && [box.x, box.y, box.width, box.height];
    };
    const start = measure();
    if (!start?.[2] || !start[3]) throw new Error('Missing initial board');
    let frames = 0;
    let missing = 0;
    const maximum = [0, 0, 0, 0];
    let stopped = false;
    const sample = () => {
      const current = measure();
      frames++;
      if (!current) missing++;
      else
        current.forEach((value, i) => {
          maximum[i] = Math.max(
            maximum[i] ?? 0,
            Math.abs(value - (start[i] ?? 0))
          );
        });
    };
    const frameLimit = 10000;
    const observe = async () => {
      for (let frame = 0; frame < frameLimit && !stopped; frame++) {
        sample();
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      }
    };
    void observe();
    return () => {
      stopped = true;
      if (frames === frameLimit) throw new Error('Board observation timed out');
      return { start, frames, missing, maximum };
    };
  }, selector);
}

async function paint(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
}

async function expectStable(
  page: Page,
  observer: Awaited<ReturnType<typeof observeBoard>>
) {
  await paint(page);
  const report = await observer.evaluate((finish) => finish());
  await test.info().attach('board-bounds', {
    body: JSON.stringify(report),
    contentType: 'application/json',
  });
  expect(report.frames).toBeGreaterThan(2);
  expect(report.missing, JSON.stringify(report)).toBe(0);
  expect(
    Math.max(...report.maximum),
    JSON.stringify(report)
  ).toBeLessThanOrEqual(1);
  await observer.dispose();
}

async function cycle(page: Page) {
  for (const label of [
    'Change turn',
    'Show error',
    'Clear status',
    'Review',
    'Return to game',
    'Finish game',
  ]) {
    const next = page.getByTestId('advance-stage');
    await expect(next).toHaveAccessibleName(label);
    await next.click();
    await paint(page);
    if (label === 'Change turn')
      await expect(page.getByRole('timer')).toHaveCount(2);
    if (label === 'Show error') {
      await expect(page.getByText('Connection lost')).toBeVisible();
      const status = page.getByRole('region', { name: 'Game status' });
      await expect(status).toContainText('your opponent has been notified');
      if (page.viewportSize()?.width === 320) {
        await status.press('End');
        await expect
          .poll(() => status.evaluate((node) => node.scrollTop))
          .toBeGreaterThan(0);
      }
    }
    if (label === 'Clear status')
      await expect(page.locator('[data-stage-status]')).toHaveCount(0);
    if (label === 'Review') {
      await page.getByRole('button', { name: 'Previous move' }).click();
      await expect(page.getByText('Reviewing move 29')).toBeVisible();
    }
  }
  await page.getByTestId('game-result-close').click();
  await page.getByTestId('game-show-result').click();
  await page.getByRole('dialog').getByTestId('advance-stage').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1280, 800],
] as const) {
  test.describe(`rendered board at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });
    for (const [shape, board] of [
      ['square', 'arena-square'],
      ['rectangular', 'arena-disc-board'],
    ] as const) {
      test(`${shape} stays in place through turn, error, review and completion`, async ({
        page,
      }) => {
        const observer = await observeBoard(
          page,
          `product-game-arena--${shape}-transitions`,
          `[data-testid="${board}"]`
        );
        await cycle(page);
        await expectStable(page, observer);
      });
    }
    test('bot result to review, return and play again', async ({ page }) => {
      const observer = await observeBoard(
        page,
        'screens-game-sessions-result--play-again',
        '[data-testid="game-session-board"]'
      );
      await page
        .getByRole('dialog')
        .getByTestId('game-session-review-start')
        .click();
      await page.getByTestId('game-session-back-to-live').click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Play again' })
        .click();
      await expect(
        page.getByTestId('game-session-board-column-1')
      ).toBeEnabled();
      await expectStable(page, observer);
    });
    test('live to review and back', async ({ page }) => {
      const observer = await observeBoard(
        page,
        'screens-game-sessions-stage--your-turn',
        '[data-testid="game-session-board"]'
      );
      await page.getByTestId('board-moves').click();
      await page
        .getByRole('button', { name: 'Review moves', exact: true })
        .click();
      await page.getByTestId('game-session-back-to-live').click();
      await expect(page.getByTestId('board-moves')).toBeVisible();
      await expectStable(page, observer);
    });
  });
}

test('resizing refits the drawing and establishes a new stable position', async ({
  page,
}) => {
  const selector = '[data-testid="arena-square"]';
  await page.setViewportSize({ width: 390, height: 844 });
  const phone = await observeBoard(
    page,
    'product-game-arena--square-transitions',
    selector
  );
  const drawing = page.locator(selector);
  const initialWidth = await drawing.evaluate((node) => node.clientWidth);
  await expectStable(page, phone);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(() => drawing.evaluate((node) => node.clientWidth))
    .toBeGreaterThan(initialWidth);
  await paint(page);
  const desktop = await startSampling(page, selector);
  await page.getByTestId('advance-stage').press('Enter');
  await expect(page.getByRole('timer')).toHaveCount(2);
  await expectStable(page, desktop);
});

for (const [width, height] of [
  [320, 568],
  [360, 740],
  [390, 480],
  [390, 844],
  [844, 390],
  [768, 1024],
  [1280, 800],
] as const) {
  test(`Quoridor drawing stays fixed across keyboard coordinates at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const observer = await observeBoard(
      page,
      'screens-games-quoridor-hill--opening',
      '[data-testid="game-session-board"]'
    );
    const corner = page
      .locator('[data-testid="game-session-board"] [data-cell]')
      .first();
    const cell = height === 480 ? await corner.boundingBox() : null;
    const picker = page.getByTestId('game-session-board-precise-target');
    await page.getByRole('button', { name: 'Coordinates' }).press('Enter');
    await expect(picker).toBeInViewport({ ratio: 1 });
    expect((await picker.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(
      page.getByTestId('game-session-board-mode-move')
    ).toBeFocused();
    await page.keyboard.press('Tab');
    const wall = page.getByRole('button', {
      name: 'Horizontal wall',
      exact: true,
    });
    await expect(wall).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(wall).toHaveAttribute('aria-pressed', 'true');
    await paint(page);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(picker).toBeFocused();
    if (cell) expect(await corner.boundingBox()).toEqual(cell);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Done' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(picker).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Coordinates' })
    ).toBeFocused();
    await expectStable(page, observer);
  });
}

for (const [width, height] of [
  [352, 640],
  [359, 640],
  [390, 844],
  [568, 320],
  [599, 360],
] as const) {
  test(`storybook integration: phone review keeps the report beside the message at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const observer = await observeBoard(
      page,
      'screens-history-review--reviewed-move',
      '[data-game-board-content]'
    );
    const toggle = page.getByRole('button', {
      name: 'Show the whole message',
    });
    const message =
      width < height ? page.getByText(/^That builds along/) : toggle;
    const panel = page.locator('[data-game-slot="companion"]');
    await expect(
      panel.locator('[data-component="SpeechBubble"]')
    ).toBeInViewport({ ratio: 1 });
    if (width < height) {
      await expect(toggle).toHaveCount(0);
      expect(
        await message.evaluate((text) => text.scrollHeight <= text.clientHeight)
      ).toBe(true);
    }
    const report = page.getByTestId('companion-review-open');
    await expect(message).toBeInViewport({ ratio: 1 });
    await expect(report).toBeInViewport({ ratio: 1 });
    const bubble = await message.boundingBox();
    const action = await report.boundingBox();
    if (!bubble || !action) throw new Error('Missing review controls');
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(action.x);
    await report.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(report).toBeVisible();
    await expectStable(page, observer);
  });
}

test('storybook integration: short lesson keeps hinted moves tappable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 480 });
  const observer = await observeBoard(
    page,
    'screens-game-home-how-to-play--skill-check-hint',
    '[data-quoridor-surface]'
  );
  for (const square of ['d6', 'f6']) {
    const move = page.getByTestId(`practice-board-action-${square}`);
    await expect(move).toBeInViewport({ ratio: 1 });
    const box = await move.boundingBox();
    if (!box) throw new Error('Missing hinted square');
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
    await move.click({ trial: true });
  }
  await expectStable(page, observer);
});

test('storybook integration: short wall preview preserves adjacent touch targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto(
    '/iframe.html?id=screens-games-quoridor-classic--rotate-wall-preview&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await expect(page.locator('[data-preview-wall="v"]')).toBeVisible();
  const targets = page.locator('[data-testid^="game-session-board-action-"]');
  await expect(targets.first()).toBeVisible();
  const smallest = await targets.evaluateAll((cells) =>
    Math.min(
      ...cells.map((cell) => {
        const box = cell.getBoundingClientRect();
        return Math.min(box.width, box.height);
      })
    )
  );
  expect(smallest).toBeGreaterThanOrEqual(24);
});

test('storybook integration: both Pop Out actions fit the phone command row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const observer = await observeBoard(
    page,
    'screens-games-connect-four-variants--pop-out-practice',
    '[data-board-drawing]'
  );
  const drop = page.getByTestId('game-session-board-drop');
  const pop = page.getByTestId('game-session-board-pop');
  await expect(drop).toHaveAttribute('aria-pressed', 'true');
  for (const action of [pop, drop]) {
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.press('Enter');
    await expect(action).toHaveAttribute('aria-pressed', 'true');
  }
  await expectStable(page, observer);
});

async function expectNoCommandScroll(page: Page) {
  const bar = page.locator('[data-game-slot="controls"]');
  await expect
    .poll(() =>
      bar.evaluate((node) => [
        node.scrollWidth - node.clientWidth,
        node.scrollHeight - node.clientHeight,
      ])
    )
    .toEqual([0, 0]);
}

for (const [width, height] of [
  [320, 454],
  [390, 844],
] as const) {
  test(`the full rematch vote fits the result bar at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const observer = await observeBoard(
      page,
      'screens-matchmaking-result--many-players',
      '[data-component="CardTable"]'
    );
    await page.getByTestId('game-result-close').click();
    const vote = page.getByTestId('multiplayer-rematch-offered');
    await expect(vote).toContainText('2/4');
    await expect(vote).toBeInViewport({ ratio: 1 });
    await expectNoCommandScroll(page);
    await expectStable(page, observer);
  });
}

for (const result of ['after-the-game', 'rematch-requested', 'many-players']) {
  test(`the 320px result bar keeps Review and Report reachable in ${result}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const observer = await observeBoard(
      page,
      `screens-matchmaking-result--${result}`,
      result === 'many-players'
        ? '[data-component="CardTable"]'
        : '[data-board-drawing]'
    );
    await page.getByTestId('game-result-close').click();
    const bar = page.locator('[data-game-slot="controls"]');
    if (result === 'many-players') {
      const table = page.getByRole('group', { name: 'Last trick' });
      await expect(table.locator('[data-card]')).toHaveCount(4);
      await expect(
        bar.getByTestId('multiplayer-rematch-offered')
      ).toContainText('2/4');
      await expect(
        bar.getByTestId('multiplayer-new-opponent')
      ).not.toHaveAccessibleName(/5\+0/);
    }
    const report = bar.getByTestId('multiplayer-report');
    await expect(report).toBeInViewport({ ratio: 1 });
    await expect(bar.getByTestId('multiplayer-open-moves')).toBeInViewport({
      ratio: 1,
    });
    await expectNoCommandScroll(page);
    await expectStable(page, observer);
    await report.click();
    await expect(page.getByTestId('multiplayer-report-send')).toBeVisible();
    if (result === 'many-players') {
      await expect(page.getByTestId('multiplayer-report-send')).toBeDisabled();
      await page.getByTestId('multiplayer-report-red').click();
      await expect(page.getByRole('dialog')).toHaveAccessibleName(
        /Report morgan/i
      );
    }
  });
}

for (const [width, result, primary, secondary] of [
  [568, 'won', 'new-opponent', 'offer-rematch'],
  [600, 'won', 'new-opponent', 'offer-rematch'],
  [568, 'rematch-offered', 'accept-rematch', 'decline-rematch'],
] as const) {
  test(`the short landscape result rail fits ${result} at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 320 });
    const observer = await observeBoard(
      page,
      `screens-matchmaking-live-match--${result}`,
      '[data-board-drawing]'
    );
    await page.getByTestId('game-result-close').click();
    const bar = page.locator('[data-game-slot="controls"]');
    const more = bar.getByTestId('game-command-more');
    for (const action of [
      bar.getByTestId(`multiplayer-${primary}`),
      bar.getByTestId(`multiplayer-${secondary}`),
      more,
    ]) {
      await expect(action).toBeInViewport({ ratio: 1 });
      const size = await action.evaluate((button) => {
        const { width, height } = button.getBoundingClientRect();
        return {
          width,
          height,
          contentWidth: button.scrollWidth,
          contentHeight: button.scrollHeight,
        };
      });
      expect(size.height).toBeGreaterThanOrEqual(44);
      expect(size.width).toBeGreaterThanOrEqual(44);
      expect(size.contentWidth).toBeLessThanOrEqual(size.width);
      expect(size.contentHeight).toBeLessThanOrEqual(size.height);
    }
    await more.press('Enter');
    const report = page.getByTestId('multiplayer-report');
    await expect(report).toBeInViewport({ ratio: 1 });
    await expectStable(page, observer);
    await report.press('Enter');
    await expect(page.getByTestId('multiplayer-report-send')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
  });
}
