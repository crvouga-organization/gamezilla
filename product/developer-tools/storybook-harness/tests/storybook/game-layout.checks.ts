import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../storybook/browser-test';
import { expectControlLabelsToFit } from './geometry-check';

async function openGame(
  page: Page,
  story: string,
  width: number,
  height = 900
) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function containedItems(containers: Locator, selector: string) {
  return containers.evaluateAll(
    (elements, itemSelector) =>
      elements.flatMap((container) => {
        const outer = container.getBoundingClientRect();
        return Array.from(container.querySelectorAll(itemSelector)).flatMap(
          (item) => {
            const inner = item.getBoundingClientRect();
            const contained =
              item.checkVisibility() &&
              inner.width > 0 &&
              inner.height > 0 &&
              inner.left >= outer.left &&
              inner.right <= outer.right &&
              inner.top >= outer.top &&
              inner.bottom <= outer.bottom;
            return contained
              ? []
              : [
                  {
                    item:
                      item.textContent || item.getAttribute('data-component'),
                    surface: container.textContent,
                    inner: [inner.left, inner.right, inner.top, inner.bottom],
                    outer: [outer.left, outer.right, outer.top, outer.bottom],
                  },
                ];
          }
        );
      }),
    selector
  );
}

// regression: word-tiles-three-player-facts-overflow
test('storybook integration: three Word Tiles players keep every fact inside its seat', async ({
  page,
}) => {
  const facts =
    '[data-component="GameSeatSwatch"], [data-component="GameSeatStat"], [data-component="Badge"]';
  await openGame(page, 'screens-games-word-tiles-board--three-players', 390);
  const chips = page.locator('[data-component="GamePlayerChip"]');
  await expect(chips).toHaveCount(3);
  await expect(chips.getByText('7 tiles', { exact: true })).toHaveCount(3);
  for (const score of ['112', '120'])
    await expect(chips.getByText(score, { exact: true })).toBeVisible();
  expect(await containedItems(chips, facts)).toEqual([]);
  await openGame(
    page,
    'screens-games-word-tiles-board--three-player-match',
    390
  );
  await expect(chips).toHaveCount(3);
  await expect(chips.getByText('7 tiles', { exact: true })).toHaveCount(2);
  await expect(chips.getByText('You', { exact: true })).toBeVisible();
  expect(await containedItems(chips, facts)).toEqual([]);
});

for (const sample of [
  {
    story: 'screens-games-quoridor-hill--opening',
    commands: ['Move pawn', 'Horizontal wall', 'Vertical wall'],
  },
  {
    story: 'screens-games-word-tiles-board--your-turn',
    commands: ['Play word', 'Recall tiles', 'Undo', 'Redo', 'Pass'],
  },
]) {
  // regression: desktop-game-record-command-clipping
  test(`storybook integration: ${sample.story} keeps complete commands inside the board workspace`, async ({
    page,
  }) => {
    await openGame(page, sample.story, 1440);
    if (sample.story.includes('quoridor'))
      await page.getByRole('button', { name: 'Coordinates' }).press('Enter');
    const panel = sample.story.includes('quoridor')
      ? page.getByTestId('game-session-board-tools')
      : page.getByRole('group', { name: 'Word actions' });
    await expect(panel).toHaveCount(1);
    if (sample.story.includes('word-tiles'))
      await page.getByTestId('game-session-board-more').click();
    for (const name of sample.commands)
      await expect(
        panel.getByRole('button', { name, exact: true })
      ).toBeVisible();
    const surface = sample.story.includes('quoridor')
      ? panel
      : page.locator('[data-word-tile-workspace]');
    const commands = sample.story.includes('quoridor')
      ? 'button'
      : '[data-panel-id="word-moves"] button';
    await expect(surface).toHaveCount(1);
    expect(await containedItems(surface, commands)).toEqual([]);
  });
}

// regression: word-tiles-compact-bonus-labels-hidden
test('storybook integration: compact Word Tiles bonuses remain readable without color', async ({
  page,
}) => {
  await openGame(page, 'screens-games-word-tiles-board--opening', 390);
  const board = page.locator('[data-component="WordTileBoard"]');
  await expect(board).toBeVisible();
  for (const label of ['2L', '3L', '2W', '3W', '★']) {
    const labels = board.getByText(label, { exact: true });
    expect(await labels.count()).toBeGreaterThan(0);
    const unreadable = await labels.evaluateAll((elements) =>
      elements
        .map((element) => ({
          label: element.textContent,
          visible: element.checkVisibility(),
          fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        }))
        .filter((label) => !label.visible || label.fontSize < 12)
    );
    expect(unreadable).toEqual([]);
  }
});

for (const width of [390, 1440]) {
  // regression: light-cycles-finished-steering-instructions
  test(`storybook integration: finished Light Cycles offers next steps without steering advice at ${width}`, async ({
    page,
  }) => {
    await openGame(page, 'screens-games-light-cycles-stage--finished', width);
    await page.getByTestId('game-show-result').click();
    await expect(
      page.getByRole('heading', { name: 'jordan_plays won', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Rematch', exact: true })
    ).toBeVisible();
    await expect(
      page.getByText('Swipe the arena or use the pad to steer.', {
        exact: false,
      })
    ).not.toBeVisible();
    await expect(
      page.getByText('Steer with the arrow keys or W, A, S and D.', {
        exact: false,
      })
    ).not.toBeVisible();
  });
}

// regression: desktop-game-record-command-clipping
test('storybook integration: literal Quoridor wall tools fit their board workspace', async ({
  page,
}) => {
  await openGame(page, 'screens-games-quoridor-hill--opening', 1440);
  await page.getByRole('button', { name: 'Coordinates' }).press('Enter');
  const tools = page.getByTestId('game-session-board-tools');
  for (const name of ['Move pawn', 'Horizontal wall', 'Vertical wall'])
    await expect(
      tools.getByRole('button', { name, exact: true })
    ).toBeVisible();
  expect(await containedItems(tools, 'button')).toEqual([]);
});

// regression: light-cycles-finished-steering-instructions
test('storybook integration: literal finished Light Cycles keeps next steps without steering', async ({
  page,
}) => {
  await openGame(page, 'screens-games-light-cycles-stage--finished', 390);
  await page.getByTestId('game-show-result').click();
  await expect(
    page.getByRole('heading', { name: 'jordan_plays won', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Rematch', exact: true })
  ).toBeVisible();
  await expect(
    page.getByText('Swipe the arena or use the pad to steer.', { exact: false })
  ).not.toBeVisible();
  await expect(
    page.getByText('Steer with the arrow keys or W, A, S and D.', {
      exact: false,
    })
  ).not.toBeVisible();
});

// regression: chrome-breadcrumb-current-place-clipped
test('storybook integration: social chrome narrow breadcrumb preserves the current place', async ({
  page,
}) => {
  await openGame(page, 'components-navigation-chromebreadcrumb--states', 390);
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).last();
  await expect(
    trail.getByRole('link', {
      name: 'The extremely long and very descriptive name of a space about board games',
    })
  ).toBeVisible();
  await expect(trail.getByText('Connect Four', { exact: true })).toBeVisible();
  expect(await containedItems(trail, '[aria-current="page"]')).toEqual([]);
});

test('storybook integration: social chrome narrow steps keep status words inside the track', async ({
  page,
}) => {
  await openGame(page, 'components-inputs-steptrack--states', 390);
  const tracks = page.locator('[data-component="StepTrack"]');
  await expect(tracks).toHaveCount(2);
  expect(await containedItems(tracks, 'li > *')).toEqual([]);
  const overflow = await tracks.evaluateAll((elements) =>
    elements.flatMap((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 &&
        bounds.right <= document.documentElement.clientWidth
        ? []
        : [
            {
              left: bounds.left,
              right: bounds.right,
              viewport: document.documentElement.clientWidth,
            },
          ];
    })
  );
  expect(overflow).toEqual([]);
  const clippedWords = await tracks.evaluateAll((elements) =>
    elements.flatMap((element) => {
      const words: {
        text: string | null;
        right: number;
        viewport: number;
      }[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let step = 0; step < 100000 && walker.nextNode() !== null; step++) {
        if (!walker.currentNode.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        for (const rect of range.getClientRects()) {
          if (
            rect.right > document.documentElement.clientWidth ||
            rect.left < 0
          )
            words.push({
              text: walker.currentNode.textContent,
              right: rect.right,
              viewport: document.documentElement.clientWidth,
            });
        }
      }
      return words;
    })
  );
  expect(clippedWords).toEqual([]);
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1024, 768],
  [1440, 900],
] as const) {
  test(`storybook integration: puzzle feedback and action labels fit at ${width}x${height}`, async ({
    page,
  }) => {
    await openGame(
      page,
      'screens-puzzle-feed-stage--wrong-move&args=ratingChange:unrated;elapsedMs:160000',
      width,
      height
    );
    await expect(page.getByTestId('puzzle-feed-unrated-label')).toBeVisible();
    if (width === 320) {
      await expect(page.getByTestId('puzzle-feed-move-ply-0')).toBeInViewport({
        ratio: 1,
      });
    }
    const heading = page.locator('[data-speech-heading]');
    await expect(heading).toContainText('Wrong move');
    await expect(heading.getByTestId('puzzle-feed-status-row')).toBeVisible();
    expect(
      await containedItems(
        page.locator('[data-game-slot="companion"]'),
        '[data-component="SpeechBubble"]'
      )
    ).toEqual([]);
    expect(
      await containedItems(heading, '[data-testid="puzzle-feed-status-row"]')
    ).toEqual([]);
    const controls = page.locator('[data-game-slot="controls"]');
    await expect(
      controls.getByRole('button', { name: 'Reveal and end attempt' })
    ).toBeVisible();
    const labels = controls.locator('button p');
    await expect(labels.filter({ hasText: /^Reveal/ })).toBeVisible();
    await expectControlLabelsToFit(page);
  });
}

// regression: companion-bubble-cut-in-bot-game
test("storybook integration: a bot game shows the companion's whole bubble on phones", async ({
  page,
}) => {
  const companion = page.locator('[data-game-slot="companion"]');
  const bubble = '[data-component="SpeechBubble"]';
  for (const [width, height] of [
    [320, 568],
    [390, 480],
    [414, 714],
    [390, 844],
  ] as const) {
    await openGame(
      page,
      'screens-games-chess-companion--game-start',
      width,
      height
    );
    await expect(companion.locator(bubble)).toBeVisible();
    expect(
      await containedItems(companion, bubble),
      `${width}x${height}`
    ).toEqual([]);
  }
});

async function heartsTableSize(page: Page) {
  return page.locator('[data-hearts-table]').evaluate((table) => {
    const height = (element: Element | null | undefined) =>
      Math.round(element?.getBoundingClientRect().height ?? 0);
    return {
      felt: height(table.querySelector('[data-table-felt]')),
      tray: height(table.lastElementChild),
      fit: table.parentElement?.style.zoom ?? '',
    };
  });
}

async function expectOneHeartsTableSize(
  page: Page,
  width: number,
  height: number
) {
  const sizes: Awaited<ReturnType<typeof heartsTableSize>>[] = [];
  for (const phase of [
    'passing',
    'pass-three-cards',
    'cards-on-their-way',
    'your-turn-to-play',
  ]) {
    await openGame(page, `screens-games-hearts-board--${phase}`, width, height);
    sizes.push(await heartsTableSize(page));
  }
  const [dealt, ...later] = sizes;
  expect(dealt?.fit).toBe('');
  for (const size of later) expect(size).toEqual(dealt);
}

// regression: hearts-table-resizes-between-phases
test('storybook integration: the Hearts table keeps one size from choosing a pass into play on a short phone', async ({
  page,
}) => {
  await expectOneHeartsTableSize(page, 390, 757);
});

// regression: hearts-table-resizes-between-phases
test('storybook integration: the Hearts table keeps one size from choosing a pass into play on a tall phone', async ({
  page,
}) => {
  await expectOneHeartsTableSize(page, 390, 844);
});

async function expectPuzzleFillsContentHeight(
  page: Page,
  target: {
    readonly story: string;
    readonly surfaceSelector: string;
    readonly width: number;
    readonly height: number;
  }
) {
  await openGame(page, target.story, target.width, target.height);
  const information = await page
    .locator('[data-game-information]')
    .boundingBox();
  const board = await page.locator('[data-game-board]').boundingBox();
  const surface = await page.locator(target.surfaceSelector).boundingBox();
  const controls = await page
    .locator('[data-game-slot="controls"]')
    .boundingBox();
  if (!information || !board || !surface || !controls)
    throw new Error(
      `Missing layout region for ${target.story} at ${target.width}x${target.height}`
    );
  expect(
    Math.abs(board.y - information.y - information.height)
  ).toBeLessThanOrEqual(1);
  expect(controls.y - (board.y + board.height)).toBeLessThanOrEqual(1);
  expect(controls.y + controls.height).toBeLessThanOrEqual(target.height + 1);
  expect(
    await page
      .locator('[data-game-board]')
      .evaluate((element) => element.scrollHeight - element.clientHeight)
  ).toBeLessThanOrEqual(1);
  const fillsAxis =
    Math.abs(surface.width - board.width) <= 1 ||
    Math.abs(surface.height - board.height) <= 1;
  expect(fillsAxis).toBe(true);
}

test('storybook integration: phone puzzles fill the full height between companion and controls', async ({
  page,
}) => {
  for (const [story, surfaceSelector] of [
    [
      'screens-games-numberlink-catalog--first-threads',
      '[data-testid="numberlink-board"]',
    ],
    [
      'screens-games-sokoban-catalog--first-warehouse',
      '[data-testid="sokoban-board"]',
    ],
  ] as const) {
    for (const [width, height] of [
      [390, 844],
      [414, 896],
      [414, 506],
    ] as const) {
      await expectPuzzleFillsContentHeight(page, {
        story,
        surfaceSelector,
        width,
        height,
      });
    }
  }
});

test('storybook integration: Sokoban deadlock warning floats without shifting or resizing the board', async ({
  page,
}) => {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [2327, 1198],
  ] as const) {
    await openGame(page, 'screens-games-sokoban-puzzle--fresh', width, height);
    const board = page.getByTestId('sokoban-board');
    const stage = page.locator('[data-game-board]');
    const beforeBoard = await board.boundingBox();
    const beforeStage = await stage.boundingBox();
    expect(beforeBoard).not.toBeNull();
    expect(beforeStage).not.toBeNull();

    await board.focus();
    await board.press('ArrowRight');
    await board.press('ArrowRight');
    await board.press('ArrowRight');

    const warning = page.getByTestId('sokoban-deadlock');
    await expect(warning).toBeVisible();
    expect(await board.boundingBox()).toEqual(beforeBoard);
    expect(await stage.boundingBox()).toEqual(beforeStage);
    expect(
      await stage.evaluate(
        (element) => element.scrollHeight - element.clientHeight
      )
    ).toBeLessThanOrEqual(1);

    await page.getByTestId('sokoban-deadlock-explain').click();
    await expect(page.getByTestId('sokoban-deadlock-recovery')).toBeVisible();
    expect(await board.boundingBox()).toEqual(beforeBoard);
    expect(await stage.boundingBox()).toEqual(beforeStage);

    await page.getByTestId('sokoban-deadlock-undo').click();
    await expect(warning).toHaveCount(0);
    expect(await board.boundingBox()).toEqual(beforeBoard);
    expect(await stage.boundingBox()).toEqual(beforeStage);
  }
});
