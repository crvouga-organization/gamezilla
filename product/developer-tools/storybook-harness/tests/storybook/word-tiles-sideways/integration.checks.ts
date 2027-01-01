import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function openStory(
  page: Page,
  story: string,
  kind: 'board' | 'relay' | 'review' = 'board'
): Promise<void> {
  await page.goto(
    `/iframe.html?id=screens-games-word-tiles-${kind}--${story}&viewMode=story`
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true', {
    timeout: 15_000,
  });
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

async function moveBetweenScoringPlays(step: Locator, reverse: Locator) {
  await step.press('Enter');
  await expect(step).toBeDisabled();
  await expect(reverse).toBeFocused();
  await expect(reverse).toBeInViewport({ ratio: 1 });
}

test('storybook integration: Word Tiles keyboard practice starts on a tile and returns to the selected scoring play', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, 'scoring-plays', 'review');
  const dialog = page.getByRole('dialog', { name: 'Scoring plays' });
  const button = (name: string) =>
    dialog.getByRole('button', { name, exact: true });
  const practice = button('Try another play');
  const back = button('Back to scoring plays');
  const tile = dialog.getByTestId('game-session-board-practice-rack-0');
  const center = dialog.getByTestId('game-session-board-practice-cell-h8');
  for (const size of [
    { width: 390, height: 844 },
    { width: 320, height: 454 },
  ]) {
    await page.setViewportSize(size);
    await practice.press('Enter');
    await expect(tile).toBeFocused();
    await expect(tile).toBeInViewport({ ratio: 1 });
    await expect(tile).toHaveAttribute('aria-pressed', 'false');
    await expect(center).toHaveAttribute('data-state', 'empty');
    await page.keyboard.press('Enter');
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Shift+Tab');
    await expect(center).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(center).toHaveAttribute('data-state', 'tentative');
    await back.press('Enter');
    await expect(practice).toBeFocused();
    await expect(practice).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByText(/^Turn 1 · .* · 20 points/)).toBeVisible();
    await expect(
      dialog.getByTestId('game-session-board-review-cell-g8')
    ).toHaveAttribute('data-state', 'empty');
  }
  const previous = button('Previous');
  const next = button('Next');
  await expect(previous).toBeDisabled();
  await moveBetweenScoringPlays(next, previous);
  await practice.press('Enter');
  await expect(button('I, 1 point')).toBeFocused();
  await expect(button('I, 1 point')).toBeInViewport({ ratio: 1 });
  await back.press('Enter');
  await expect(practice).toBeFocused();
  await expect(practice).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByText(/^Turn 2 · .* · 11 points/)).toBeVisible();
  await expect(
    dialog.getByTestId('game-session-board-review-cell-i9')
  ).toHaveAttribute('data-state', 'recent');
  await moveBetweenScoringPlays(previous, next);
  await expect(dialog.getByText(/^Turn 1 · .* · 20 points/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(
    page.getByTestId('game-session-board-review-scoring')
  ).toBeFocused();
});

for (const [story, name] of [
  ['relay-unreadable', 'Puzzle library'],
  ['relay-unreadable-pack', 'Pack overview'],
] as const) {
  test(`storybook integration: a damaged Word Tiles relay offers ${name} after rotation`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await openStory(page, story, 'relay');
    const notice = page.getByTestId('word-tiles-relay-unreadable');
    const exit = notice.getByRole('button', { name });
    await expect(notice).toContainText('This attempt is kept.');
    await expect(notice.getByRole('button')).toHaveCount(1);
    await expect(page.getByTestId('word-tiles-puzzle-submit')).toHaveCount(0);
    await expect(page.getByTestId('word-tiles-puzzle-recall')).toHaveCount(0);
    await expect(exit).toBeInViewport({ ratio: 1 });
    await exit.click({ trial: true });
    await exit.focus();
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(exit).toBeFocused();
    await expect(exit).toBeInViewport({ ratio: 1 });
    await exit.press('Enter');
  });
}

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (box === null) throw new Error('The element is not drawn');
  return box;
}

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}

test.describe('Word Tiles exchange', () => {
  test.use({ hasTouch: true });

  test('storybook integration: Word Tiles keeps exchange choices and all three actions in view through rotation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStory(page, 'choosing-tiles-to-exchange');
    const part = (id: string) => page.getByTestId(`game-session-board-${id}`);
    const confirm = part('exchange-confirm');
    const more = part('more');
    const cancel = part('exchange-cancel');
    const tile = part('rack-77');
    await expect(confirm).toHaveAccessibleName('Exchange 2 tiles');
    const row = await boxOf(confirm);
    const moreBox = await boxOf(more);
    expect(moreBox.y).toBeGreaterThanOrEqual(row.y);
    expect(moreBox.y + moreBox.height).toBeLessThanOrEqual(row.y + row.height);
    for (const [width, height] of [
      [320, 454],
      [568, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const control of [part('rack'), confirm, cancel, more]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        expect((await boxOf(control)).height).toBeGreaterThanOrEqual(44);
      }
      await expect(tile).toHaveAttribute('aria-pressed', 'true');
      await expect(part('rack-69')).toHaveAttribute('aria-pressed', 'true');
      await expect(part('status')).toContainText('Ends turn · 0 points');
      await confirm.click({ trial: true });
      await more.click({ trial: true });
    }
    await tile.tap();
    await expect(confirm).toHaveAccessibleName('Exchange 1 tile');
    await expect(tile).toHaveAttribute('aria-pressed', 'false');
    await tile.press('Space');
    await expect(confirm).toHaveAccessibleName('Exchange 2 tiles');
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await cancel.tap();
    await expect(confirm).toHaveCount(0);
    await expect(part('submit')).toBeVisible();
    await expect(tile).toHaveAttribute('aria-pressed', 'false');
    await expect(part('rack-69')).toHaveAttribute('aria-pressed', 'false');
  });
});

function squaresInView(page: Page): Promise<{ across: number; down: number }> {
  return page
    .getByRole('region', { name: 'Scrollable word board' })
    .evaluate((board) => {
      const view = board.getBoundingClientRect();
      const across = new Set<number>();
      const down = new Set<number>();
      for (const square of board.querySelectorAll('[data-cell]')) {
        const box = square.getBoundingClientRect();
        if (box.left >= view.left - 1 && box.right <= view.right + 1)
          across.add(Math.round(box.left));
        if (box.top >= view.top - 1 && box.bottom <= view.bottom + 1)
          down.add(Math.round(box.top));
      }
      return { across: across.size, down: down.size };
    });
}

for (const [width, height, across] of [
  [568, 320, 5],
  [640, 360, 7],
  [667, 375, 7],
  [740, 340, 7],
  [844, 390, 15],
  [915, 330, 15],
  [915, 412, 15],
] as const) {
  test(`storybook integration: word-tiles sideways ${width}x${height} shows the board, the rack and the move together`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openStory(page, 'opening');
    const squares = await squaresInView(page);
    expect(squares.across).toBeGreaterThanOrEqual(across);
    expect(squares.down).toBeGreaterThanOrEqual(6);
    const stage = await boxOf(page.locator('[data-game-board]'));
    const board = await boxOf(
      page.getByRole('region', { name: 'Scrollable word board' })
    );
    expect(inside(board, stage)).toBe(true);
    for (const id of ['rack', 'submit', 'more']) {
      const part = await boxOf(page.getByTestId(`game-session-board-${id}`));
      expect(inside(part, stage), id).toBe(true);
      expect(part.x, id).toBeGreaterThanOrEqual(board.x + board.width);
    }
  });
}

test('storybook integration: Word Tiles separates missed points and the rack bonus from the game score', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, 'missed-bingo', 'review');
  const bubble = page.locator('[data-component="SpeechBubble"]');
  await expect(bubble.getByText('Score 6–0')).toBeInViewport({ ratio: 1 });
  await expect(
    bubble.getByText(/^66 points short\. Best score: 72\./)
  ).toBeInViewport({ ratio: 1 });
  const expand = bubble.getByRole('button', { name: 'Show the whole message' });
  await expand.press('Enter');
  await expect(bubble).toContainText('Estimated equity change');
  await bubble
    .getByRole('button', { name: 'Show less of the message' })
    .press('Enter');
  await expect(expand).toBeInViewport({ ratio: 1 });
  await openStory(page, 'review-bingo-turn', 'review');
  await expect(bubble).toContainText('TRAINEES d10 60');
  await expect(bubble.getByText('Score 84–4')).toBeInViewport({ ratio: 1 });
  await expect(bubble.getByText('50-point seven-tile bonus.')).toBeInViewport({
    ratio: 1,
  });
});

async function expectBonusSuggestion(page: Page) {
  const board = page.getByTestId('game-replay-board');
  await expect(board).toBeInViewport({ ratio: 1 });
  await expect(board.locator('[data-cell="h4"]')).toHaveAttribute(
    'data-letter',
    'S'
  );
  await expect(board.locator('[data-cell="h10"]')).toHaveAttribute(
    'data-letter',
    'N'
  );
  const { width, height } = await boxOf(board);
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(128);
}

test('storybook integration: Word Tiles bonus drill restores keyboard play after reset and returns to the bonus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await openStory(page, 'missed-bingo', 'review');
  const better = page.getByTestId('companion-review-best');
  const more = page.getByTestId('game-command-more');
  await more.press('Enter');
  await better.press('Enter');
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  const launcher = page.getByRole('button', {
    name: 'Replay seven-tile bonus',
  });
  const reset = page.getByRole('button', { name: 'Reset drill' });
  const back = page.getByRole('button', { name: 'Back to review' });
  const first = page.getByTestId('word-tiles-puzzle-rack-0');
  const center = page.getByTestId('word-tiles-puzzle-cell-h8');
  await launcher.press('Enter');
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+Tab');
  await expect(center).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(center).toHaveAttribute('data-state', 'tentative');
  await reset.press('Enter');
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(center).toHaveAttribute('data-state', 'empty');
  await back.press('Enter');
  await expect(launcher).toBeFocused();
  await expect(launcher).toBeInViewport({ ratio: 1 });
  await expectBonusSuggestion(page);
  await page.keyboard.press('Enter');
  await expect(first).toBeFocused();
  await back.press('Enter');
  await expect(launcher).toBeFocused();
  await page.setViewportSize({ width: 768, height: 512 });
  await expect(more).toHaveCount(0);
  await better.press('Enter');
  await expect(better).toBeFocused();
  await expect(better).toHaveAccessibleName('Better move');
});

for (const [width, height] of [
  [320, 454],
  [320, 496],
  [320, 568],
  [568, 320],
  [768, 512],
] as const) {
  test(`storybook integration: word-tiles review drill at ${width}x${height} keeps Play word and the solved board in view`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(
      '/iframe.html?id=screens-games-word-tiles-review--missed-bingo&viewMode=story'
    );
    const root = page.locator('#storybook-root');
    await expect(root).toHaveAttribute('data-story-ready', 'true', {
      timeout: 15_000,
    });
    await expect(root).not.toHaveAttribute('data-story-status', 'error');
    const better = page.getByTestId('companion-review-best');
    if (!(await better.isVisible())) {
      await page.getByTestId('game-command-more').click();
    }
    await better.click();
    await expectBonusSuggestion(page);
    await page.getByRole('button', { name: 'Replay seven-tile bonus' }).click();
    const part = (id: string) => page.getByTestId(`word-tiles-puzzle-${id}`);
    await expect(part('rack')).toBeVisible();
    await expect(part('rack')).toBeInViewport({ ratio: 1 });
    const stage = await boxOf(page.locator('[data-game-board]'));
    const stearin = [76, 80, 17, 0, 70, 36, 53];
    for (const [index, tile] of stearin.entries()) {
      await part(`rack-${tile}`).click();
      await part(`cell-h${4 + index}`).click();
    }
    await expect(part('submit')).toBeEnabled();
    for (const id of ['rack', 'submit', 'recall']) {
      const box = await boxOf(part(id));
      expect(inside(box, stage), id).toBe(true);
      expect(box.height, id).toBeGreaterThanOrEqual(44);
    }
    await part('submit').click();
    await expect(part('complete')).toContainText('Puzzle solved');
    await expect(part('score')).toContainText('72 of 72');
    await expect
      .poll(async () => {
        const board = await boxOf(page.getByTestId('word-tiles-puzzle'));
        return (
          inside(board, stage) && Math.min(board.width, board.height) >= 180
        );
      })
      .toBe(true);
    const back = page.getByRole('button', { name: 'Back to review' });
    await expect(back).toBeFocused();
    await back.click();
    await expect(
      page.getByRole('button', { name: 'Replay seven-tile bonus' })
    ).toBeFocused();
    await expect(
      page.getByRole('button', { name: 'View report' })
    ).toBeVisible();
    await expect(part('complete')).toHaveCount(0);
    await expectBonusSuggestion(page);
  });
}

const SMALL_AND_COMMON_PHONE = [
  { width: 640, height: 360 },
  { width: 844, height: 390 },
];

// regression: word-tiles-more-actions-below-the-edge
test('storybook integration: word-tiles sideways opens the other actions on the screen', async ({
  page,
}) => {
  for (const size of SMALL_AND_COMMON_PHONE) {
    await page.setViewportSize(size);
    await openStory(page, 'more-actions');
    expect(
      inside(
        await boxOf(page.getByRole('group', { name: 'More actions' })),
        await boxOf(page.locator('[data-game-board]'))
      ),
      `${size.width}x${size.height}`
    ).toBe(true);
  }
});

// regression: word-tiles-finished-board-tiny-sideways
test('storybook integration: word-tiles sideways keeps a finished board readable', async ({
  page,
}) => {
  for (const size of SMALL_AND_COMMON_PHONE) {
    await page.setViewportSize(size);
    await openStory(page, 'game-over');
    await page.getByTestId('game-result-close').click();
    const stage = await boxOf(page.locator('[data-game-board]'));
    const board = await boxOf(page.getByTestId('game-session-board'));
    expect(board.height, `${size.width}x${size.height}`).toBeGreaterThan(
      stage.height * 0.6
    );
    await expect(page.getByText('Final scoring')).toBeInViewport();
  }
});

test('storybook integration: word-tiles sideways keeps the blank choices, nearby squares and cancel button visible together', async ({
  page,
}) => {
  for (const [width, height] of [
    [568, 320],
    [600, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openStory(page, 'blank-letter-picker');
    const choices = page.getByRole('group', {
      name: 'Choose the letter your blank plays',
    });
    const cancel = page.getByRole('button', { name: 'Cancel blank placement' });
    await expect(choices.getByRole('button')).toHaveCount(26);
    await expect(choices).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByTestId('game-session-board-blank-context')
    ).toBeInViewport({ ratio: 1 });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('game-session-board-blank-A')).toBeFocused();
    await cancel.click();
    await expect(choices).toHaveCount(0);
    const center = page.getByTestId('game-session-board-cell-h8');
    await expect(center).toHaveAttribute('data-state', 'empty');
    await expect(center).toBeFocused();
  }
});

async function expectPuzzleToolbar(page: Page, screen: Box, board: Box) {
  const tools = page.locator('[data-space-row="actions"]').getByRole('button');
  const boxes = await Promise.all((await tools.all()).map(boxOf));
  expect(boxes.length).toBeGreaterThan(1);
  let right = board.x + board.width;
  for (const tool of boxes.sort((first, second) => first.x - second.x)) {
    expect(inside(tool, screen)).toBe(true);
    expect(tool.x).toBeGreaterThanOrEqual(right);
    expect(Math.min(tool.width, tool.height)).toBeGreaterThanOrEqual(40);
    right = tool.x + tool.width;
  }
  await expect(page.locator('[data-square-details]')).toBeInViewport({
    ratio: 1,
  });
}

// regression: word-tiles-puzzle-board-too-tall-sideways
test('storybook integration: word-tiles sideways puzzle keeps the board and the rack on the screen', async ({
  page,
}) => {
  for (const [width, height] of [
    [550, 320],
    [568, 320],
    [600, 360],
    [667, 375],
    [740, 360],
    [844, 390],
    [932, 430],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(
      '/iframe.html?id=screens-games-word-tiles-puzzle--enlarged-blank&viewMode=story'
    );
    const root = page.locator('#storybook-root');
    await expect(root).toHaveAttribute('data-story-ready', 'true');
    await expect(root).not.toHaveAttribute('data-story-status', 'error');
    const board = await boxOf(
      page.getByRole('region', { name: 'Scrollable word board' })
    );
    const screen = { x: 0, y: 0, width, height };
    expect(inside(board, screen)).toBe(true);
    if (height === 320) await expectPuzzleToolbar(page, screen, board);
    for (const id of ['target', 'rack', 'submit', 'recall']) {
      const part = await boxOf(page.getByTestId(`word-tiles-puzzle-${id}`));
      expect(inside(part, screen), id).toBe(true);
      expect(part.x, id).toBeGreaterThanOrEqual(board.x + board.width);
      if (id === 'submit' || id === 'recall') {
        expect(part.height, id).toBeGreaterThanOrEqual(44);
      }
    }
    if (height === 320) {
      await page.getByTestId('word-tiles-puzzle-recall').click();
      await expect(page.getByTestId('word-tiles-puzzle-submit')).toBeDisabled();
    }
  }
});
