import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const STORIES = [
  'screens-space-device-control--guest-host-offline',
  'screens-space-device-control--guest-mirror-host-offline',
];

async function open(page: Page, story: string, globals = '') {
  const options = globals ? `&globals=${globals}` : '';
  await page.goto(`/iframe.html?id=${story}&viewMode=story${options}`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function openSpace(
  page: Page,
  story: string,
  width: number,
  height = width === 390 ? 844 : 900
) {
  await page.setViewportSize({ width, height });
  await open(page, story);
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.locator('[data-space-row="stage"]')).toHaveRole('region');
  await expect(page.locator('[data-space-row="stage"]')).toHaveAccessibleName(
    /.+/
  );
}

async function expectWholePosition(
  well: Locator,
  drawing: Locator,
  statuses: readonly Locator[]
) {
  await expect(drawing).toBeInViewport({ ratio: 0.998 });
  const area = await well.boundingBox();
  const board = await drawing.boundingBox();
  if (!area || !board) throw new Error('Missing game board');
  const aspect = await drawing.evaluate((element) =>
    element instanceof SVGSVGElement
      ? element.viewBox.baseVal.width / element.viewBox.baseVal.height
      : 1
  );
  expect(board.height).toBeGreaterThan(100);
  expect(Math.abs(board.width - board.height * aspect)).toBeLessThan(1);
  expect(board.x).toBeGreaterThanOrEqual(area.x - 1);
  expect(board.y).toBeGreaterThanOrEqual(area.y - 1);
  expect(board.x + board.width).toBeLessThanOrEqual(area.x + area.width + 1);
  expect(board.y + board.height).toBeLessThanOrEqual(area.y + area.height + 1);
  for (const status of statuses) {
    await expect(status).toBeInViewport({ ratio: 1 });
    const label = await status.boundingBox();
    if (!label) throw new Error('Missing game status');
    expect(
      label.y + label.height <= board.y + 1 ||
        label.y >= board.y + board.height - 1 ||
        label.x + label.width <= board.x + 1 ||
        label.x >= board.x + board.width - 1,
      'The viewing status must leave the full board visible'
    ).toBe(true);
  }
}

async function expectTurnClearOfPlayers(page: Page) {
  const stage = page.locator('[data-space-row="stage"]');
  const turn = stage.getByRole('heading', { level: 2 });
  await expect(turn).toBeInViewport({ ratio: 1 });
  const players = await stage
    .locator('[data-component="SpacePeopleRow"]')
    .boundingBox();
  const title = await turn.boundingBox();
  if (!players || !title) throw new Error('Missing players or turn');
  expect(
    title.y >= players.y + players.height - 1 ||
      title.x >= players.x + players.width - 1,
    'The player clocks and turn must be readable together'
  ).toBe(true);
}

test('storybook integration: a mirror can scroll between fleets without enabling play', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(
    page,
    'space-in-game--screen',
    'spaceGame:battleship;spaceViewpoint:guestMirror'
  );
  const well = page.getByRole('region', { name: 'Battleship' });
  const fleet = page.getByTestId('space-battleship-own');
  await expect(fleet).not.toBeInViewport();
  await expect(well).toHaveAttribute('tabindex', '0');
  await well.hover();
  await page.mouse.wheel(0, 600);
  await expect(fleet).toBeInViewport({ ratio: 0.998 });
  await well.press('Home');
  await expect(fleet).not.toBeInViewport();
  await expect(well.locator('button:enabled')).toHaveCount(0);
  await expect(
    page.getByText('Another device is in control.')
  ).toBeInViewport();
});

for (const [game, session, drawing] of [
  [
    'chess',
    'screens-games-chess-board--your-turn',
    '[data-component="ChessBoard"]',
  ],
  [
    'light-cycles',
    'screens-games-light-cycles-stage--riding',
    '[data-component="TrailArena"] > svg[data-testid$="-drawing"]',
  ],
] as const) {
  for (const story of ['space-in-game--screen', session]) {
    for (const view of ['hostMirror', 'guestMirror', 'guestHostOffline']) {
      test(`storybook integration: ${game} keeps the full position and status on ${story} as ${view}`, async ({
        page,
      }) => {
        await open(page, story, `spaceGame:${game};spaceViewpoint:${view}`);
        const example = story === 'space-in-game--screen';
        const well = page.locator(
          example ? '[data-space-board]' : '[data-game-board]'
        );
        const status = example
          ? page
              .getByRole('group', { name: 'Game actions' })
              .getByRole('status')
          : page.getByTestId(
              view === 'guestHostOffline'
                ? 'space-host-offline'
                : 'space-device-control-status'
            );
        const statuses = [status];
        const sizes: [number, number][] = [
          [1440, 844],
          [320, 568],
          [390, 844],
          [568, 320],
          [844, 390],
          [844, 441],
        ];
        if (example && view === 'guestHostOffline') {
          statuses.push(page.getByTestId('space-host-offline'));
          sizes.push([1024, 590], [1024, 320]);
        }
        for (const [width, height] of sizes) {
          await test.step(`${width}×${height}`, async () => {
            await page.setViewportSize({ width, height });
            await expectWholePosition(well, well.locator(drawing), statuses);
            if (example) await expectTurnClearOfPlayers(page);
          });
        }
      });
    }
  }
}

async function expectUncoveredRack(page: Page) {
  const rack = page.getByTestId('game-session-board');
  const actions = page.locator('[data-view-actions]');
  await expect(rack).toBeInViewport({ ratio: 1 });
  await expect(actions).toBeInViewport({ ratio: 1 });
  await expect(actions.getByRole('button')).toHaveCount(3);
  const buttons = await actions.getByRole('button').evaluateAll((nodes) =>
    nodes.map((node) => {
      const { top, height } = node.getBoundingClientRect();
      return { top, height };
    })
  );
  expect(new Set(buttons.map(({ top }) => top)).size).toBe(1);
  const board = await rack.boundingBox();
  if (!board) throw new Error('Expected to see the whole spectator rack');
  expect(board.width).toBeGreaterThan(100);
  for (const button of buttons) {
    expect(button.top).toBeGreaterThanOrEqual(board.y + board.height - 1);
    expect(button.height).toBeGreaterThanOrEqual(44);
  }
}

for (const [width, height] of [
  [320, 454],
  [568, 320],
  [960, 864],
] as const) {
  test(`storybook integration: offline spectator keeps the whole rack and controls at ${width}×${height}`, async ({
    page,
  }) => {
    await openSpace(
      page,
      'screens-matchmaking-live-match--watching-host-offline',
      width,
      height
    );
    const notice = page.getByTestId('space-host-offline');
    await expect(notice).toContainText('Reconnecting automatically');
    await expect(notice).toBeInViewport({ ratio: 1 });
    const focus = page.getByTestId('space-focus-board');
    await expectUncoveredRack(page);
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-game-heading]')).toBeHidden();
    await expectUncoveredRack(page);
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-game-heading]')).toBeVisible();
    await page.getByTestId('space-board-moves').click();
    await page.getByTestId('multiplayer-moves-close').click();
    await expectUncoveredRack(page);
  });
}

for (const story of STORIES)
  test(`storybook integration: ${story} keeps the page heading below the session notice on a phone`, async ({
    page,
  }) => {
    await openSpace(page, story, 390);
    const notice = page.locator('[data-component="SpaceSessionNotice"]');
    const heading = page
      .locator('[data-space-row="stage"]')
      .getByRole('heading')
      .first();
    await expect(notice).toBeVisible();
    await expect(heading).toBeVisible();
    const noticeBox = await notice.boundingBox();
    const headingBox = await heading.boundingBox();
    expect(noticeBox).not.toBeNull();
    expect(headingBox).not.toBeNull();
    expect(noticeBox?.y ?? 0).toBeLessThan(headingBox?.y ?? 0);
    expect((noticeBox?.y ?? 0) + (noticeBox?.height ?? 0)).toBeLessThanOrEqual(
      headingBox?.y ?? 0
    );
  });

test('storybook integration: a returning host leaves the page in place on a phone', async ({
  page,
}) => {
  await openSpace(page, 'screens-space-device-control--host-returns', 390);
  const main = page.locator('[data-space-row="stage"]');
  const notice = page.locator('[data-component="SpaceSessionNotice"]');
  await expect(notice).toContainText('Reconnected to the space.');
  const room = await page
    .locator('[data-component="ToastStackReserve"]')
    .boundingBox();
  const headingBox = await main.getByRole('heading').first().boundingBox();
  const noticeBox = await notice.boundingBox();
  expect(room?.height ?? 0).toBeGreaterThan(0);
  expect((room?.y ?? 0) + (room?.height ?? 0)).toBeLessThanOrEqual(
    headingBox?.y ?? 0
  );
  expect((headingBox?.y ?? 0) + (headingBox?.height ?? 0)).toBeLessThanOrEqual(
    noticeBox?.y ?? 0
  );
});

test('storybook integration: a wide space keeps its session notice off the page flow', async ({
  page,
}) => {
  await openSpace(
    page,
    'screens-space-device-control--guest-host-offline',
    1440
  );
  await expect(
    page.locator('[data-component="SpaceSessionNotice"]')
  ).toBeVisible();
  await expect(page.locator('[data-component="ToastStackReserve"]')).toHaveCSS(
    'display',
    'none'
  );
});

const PHONES = [320, 360, 390, 430] as const;
const DEVICE = 'screens-space-device-control--';

function placesInBar(bar: Element) {
  const box = bar.getBoundingClientRect();
  const buttons = [...bar.querySelectorAll('button')].map((button) =>
    Math.round(button.getBoundingClientRect().x)
  );
  return { height: Math.round(box.height), buttons };
}

function underTheMark(bar: Element) {
  const mark = bar.querySelector('[data-space-status] [role="status"]');
  if (!mark) return ['no mark in the bar'];
  const place = mark.getBoundingClientRect();
  return [
    ...bar.querySelectorAll(
      'button [data-component="Icon"], [data-testid="space-sync-indicator"]'
    ),
  ]
    .filter((other) => {
      const box = other.getBoundingClientRect();
      return (
        box.left < place.right &&
        place.left < box.right &&
        box.top < place.bottom &&
        place.top < box.bottom
      );
    })
    .map((other) => other.closest('button')?.ariaLabel ?? 'the spinner');
}

// regression: going-offline-moves-the-bar-of-a-space
test('storybook integration: the bar of a space stays as it is when a phone goes offline', async ({
  page,
}) => {
  const bar = page.locator('header[data-component="SpaceBar"]');
  for (const width of PHONES) {
    await openSpace(page, `${DEVICE}in-control`, width);
    const online = await bar.evaluate(placesInBar);
    await openSpace(page, `${DEVICE}host-offline-solo`, width);
    await expect(page.getByTestId('status-connection-missing')).toBeVisible();
    expect(await bar.evaluate(placesInBar), `${width} px`).toEqual(online);
  }
});

// regression: offline-mark-covers-the-settings-button
test('storybook integration: work offline keeps the mark clear of the buttons on a phone', async ({
  page,
}) => {
  const bar = page.locator('header[data-component="SpaceBar"]');
  for (const width of PHONES) {
    await openSpace(page, `${DEVICE}host-works-offline`, width);
    expect(await bar.evaluate(underTheMark), `${width} px`).toEqual([]);
  }
});

// regression: offline-mark-covers-the-sync-spinner
test('storybook integration: the mark and the spinner stand side by side on a phone', async ({
  page,
}) => {
  const bar = page.locator('header[data-component="SpaceBar"]');
  for (const width of PHONES) {
    await openSpace(page, `${DEVICE}guest-out-of-reach`, width);
    await expect(bar.getByTestId('space-sync-indicator')).toBeVisible();
    expect(await bar.evaluate(underTheMark), `${width} px`).toEqual([]);
  }
});

for (const [role, story] of [
  ['guest', 'screens-space-device-control--host-returns'],
  ['host', 'screens-space-home--many-people'],
] as const) {
  test(`storybook integration: ${role} picker keeps People in the bar without a roster`, async ({
    page,
  }) => {
    await openSpace(page, story, 280);
    const launcher = page.locator('[data-component="SpaceLauncher"]');
    await expect(launcher).toBeVisible();
    await expect(launcher.locator('[data-member]')).toHaveCount(0);
    const people = page
      .locator('header[data-component="SpaceBar"]')
      .getByRole('button', {
        name: /^People(?:, \d+)? in this space/,
      });
    await expect(people).toBeVisible();
    await people.focus();
    await expect(people).toBeFocused();
  });
}

for (const story of [
  'screens-history-replay--following-device',
  'screens-game-sessions-turns--following-device',
  'screens-games-chess-board--spectator-view',
]) {
  test(`storybook integration: ${story} keeps the board and controls in view after rotation`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true'
    );
    const board = page.locator('[data-game-board]').first();
    const focus = page.getByRole('button', { name: 'Focus board' });
    for (const [width, height] of [
      [480, 320],
      [533, 320],
      [540, 320],
      [549, 360],
      [550, 360],
      [568, 320],
      [599, 360],
      [667, 375],
      [915, 412],
      [390, 480],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('space-use-this-device')).toBeInViewport({
        ratio: 1,
      });
      await expect(focus).toBeInViewport({ ratio: 1 });
      await expect(board).toBeInViewport({ ratio: 0.98 });
      if (story.includes('chess')) {
        await expect(
          page.locator('[data-component="ChessBoard"]')
        ).toBeInViewport({ ratio: 0.998 });
        await page
          .getByRole('button', { name: 'Flip board' })
          .click({ trial: true });
      }
      await focus.click();
      const restore = page.getByRole('button', { name: 'Show details' });
      await expect(restore).toHaveAttribute('aria-pressed', 'true');
      await expect(board).toBeInViewport({ ratio: 0.98 });
      expect((await board.boundingBox())?.height ?? 0).toBeGreaterThan(
        height < 360 ? 160 : 200
      );
      await expect(page.locator('[data-game-information]')).toBeHidden();
      const focused = await board.boundingBox();
      expect(
        Math.abs((focused?.x ?? 0) * 2 + (focused?.width ?? 0) - width)
      ).toBeLessThan(2);
      await restore.click();
      await expect(focus).toHaveAttribute('aria-pressed', 'false');
    }
  });
}

// regression: buttons-cover-the-board-of-a-watcher
test('storybook integration: the buttons of a watcher leave the board of a sideways phone free', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(
    '/iframe.html?id=screens-games-chess-board--spectator-view&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const actions = page.locator('[data-view-actions]');
  const board = page.locator('[data-component="ChessBoard"]');
  for (const [width, height] of [
    [480, 320],
    [568, 320],
    [667, 375],
    [844, 390],
    [932, 430],
    [600, 500],
  ] as const) {
    await page.setViewportSize({ width, height });
    const size = `${width}x${height}`;
    await expect(actions, size).toBeInViewport({ ratio: 1 });
    const buttons = await actions.boundingBox();
    const squares = await board.boundingBox();
    if (buttons === null || squares === null) throw new Error(size);
    expect(squares.y + squares.height, size).toBeLessThanOrEqual(buttons.y + 1);
    expect(squares.height, size).toBeGreaterThan(100);
  }
});
