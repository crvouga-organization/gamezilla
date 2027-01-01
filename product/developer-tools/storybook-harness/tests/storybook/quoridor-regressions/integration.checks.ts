import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { expectQuoridorStoryPasses } from '../quoridor-overhaul/evidence';
import { retainEvidence } from '../word-tiles/retained-evidence';

async function lessonWithHint(page: Page, step: number) {
  await page.goto(
    '/iframe.html?id=screens-game-home-how-to-play--first-move&args=gameId:quoridor-hill&viewMode=story'
  );
  await page.getByTestId('practice-syllabus').tap();
  await page.getByTestId(`practice-lesson-${step}`).tap();
  await page.getByTestId('practice-hint').tap();
}

async function expectLessonButtons(page: Page, ...ids: string[]) {
  const board = await page.locator('[data-quoridor-surface]').boundingBox();
  if (!board) throw new Error('Missing trial board');
  for (const id of ids) {
    const button = page.getByTestId(id);
    await expect(button).toBeInViewport({ ratio: 1 });
    const bounds = await button.boundingBox();
    if (!bounds) throw new Error('Missing lesson control ' + id);
    expect(bounds.height, id).toBeGreaterThanOrEqual(44);
    expect(bounds.width, id).toBeGreaterThanOrEqual(44);
    expect(
      bounds.y + bounds.height <= board.y || bounds.x >= board.x + board.width,
      id
    ).toBe(true);
  }
  return board;
}

test.describe('short phone lessons', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('keyboard playback keeps a live action focused and returns to its origin', async ({
    page,
  }) => {
    await lessonWithHint(page, 7);
    const playExample = async () => {
      await page.getByTestId('trial-example').press('Enter');
      const forward = page.getByTestId('trial-next');
      await expect(forward).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(forward).toBeDisabled();
      await expect(page.getByTestId('trial-return')).toBeFocused();
      await page.keyboard.press('Enter');
    };
    await playExample();
    await expect(page.getByTestId('trial-example')).toBeFocused();
    await page.getByTestId('practice-board-coordinates').press('Enter');
    const routes = page.getByTestId('compare-routes');
    await routes.press('Enter');
    await playExample();
    await expect(routes).toBeFocused();
    await expect(
      page.getByTestId('practice-board-precise-target')
    ).toBeEnabled();
  });

  test('the clue and worked example stay clear of the board', async ({
    page,
  }) => {
    await lessonWithHint(page, 7);
    const board = await expectLessonButtons(
      page,
      'trial-example',
      'compare-routes'
    );
    const corner = await page
      .getByTestId('practice-board-action-e1')
      .boundingBox();
    expect(corner?.width).toBeGreaterThanOrEqual(24);
    expect(corner?.height).toBeGreaterThanOrEqual(24);
    await page.getByTestId('trial-example').tap();
    const playback = () =>
      expectLessonButtons(page, 'trial-previous', 'trial-next', 'trial-return');
    expect(await playback()).toEqual(board);
    await page.getByTestId('trial-next').tap();
    await expect(page.getByTestId('trial-example-step')).toBeInViewport({
      ratio: 1,
    });
    expect(await playback()).toEqual(board);
    await page.getByTestId('trial-return').tap();
    expect(await expectLessonButtons(page, 'trial-example')).toEqual(board);
  });
});

test.describe('short phone lessons with route comparison', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('a selected route leaves the worked example and round undo reachable', async ({
    page,
  }) => {
    await lessonWithHint(page, 9);
    const tap = (id: string) => page.getByTestId(id).tap();
    await tap('practice-board-action-e2');
    await tap('compare-routes');
    await tap('route-2');
    const board = await expectLessonButtons(
      page,
      'route-0',
      'route-2',
      'route-details',
      'undo-round',
      'trial-example'
    );
    await tap('trial-example');
    const controls = await expectLessonButtons(
      page,
      'trial-previous',
      'trial-next',
      'trial-return',
      'route-details'
    );
    expect(controls).toEqual(board);
    await tap('trial-next');
    await tap('trial-return');
    await expect(page.getByTestId('route-2')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await tap('undo-round');
    await expect(page.getByTestId('undo-round')).toHaveCount(0);
    expect(
      await expectLessonButtons(page, 'trial-example', 'route-details')
    ).toEqual(board);
  });
});

test.describe('worked examples with a planned wall', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 454 } });
  test('both ways into an example restore the plan without placing it', async ({
    page,
  }) => {
    await lessonWithHint(page, 7);
    const tap = (id: string) => page.getByTestId(id).tap();
    await tap('practice-board-coordinates');
    await tap('practice-board-mode-h');
    await tap('practice-board-precise-target');
    await page.getByRole('searchbox').fill('e5');
    await tap('practice-board-precise-e5');
    await tap('compare-routes');
    await tap('route-2');
    await tap('trial-example');
    await tap('trial-next');
    const north = page.getByTestId('route-2');
    await expect(north).toHaveAccessibleName('North green triangle distance 6');
    await expect(page.getByTestId('practice-board-wall-commit')).toHaveCount(0);
    await tap('trial-return');
    await expect(page.getByTestId('compare-routes')).toContainText('2→6');
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await tap('trial-example');
    await tap('trial-return');
    await expect(north).toHaveAttribute('aria-pressed', 'true');
    await expect(north).toContainText('2→6');
    await expect(page.getByTestId('practice-next')).toHaveCount(0);
    await tap('practice-board-wall-commit');
    await expect(page.getByTestId('practice-next')).toBeEnabled();
  });
});

test.describe('landscape lesson hints', () => {
  test.use({ hasTouch: true, viewport: { width: 568, height: 320 } });
  test('the clue fits above playback without covering lesson commands', async ({
    page,
  }) => {
    await lessonWithHint(page, 9);
    const tap = (id: string) => page.getByTestId(id).tap();
    await tap('practice-board-action-e2');
    await tap('compare-routes');
    await tap('route-2');
    const clue = page.getByText('Get to d4 as West approaches.', {
      exact: false,
    });
    await expect(clue).toBeInViewport({ ratio: 1 });
    const board = await expectLessonButtons(
      page,
      'trial-example',
      'route-0',
      'route-details',
      'undo-round'
    );
    await tap('trial-example');
    await expect(page.getByTestId('trial-example-step')).toBeInViewport({
      ratio: 1,
    });
    expect(
      await expectLessonButtons(
        page,
        'trial-next',
        'trial-return',
        'route-details',
        'practice-syllabus'
      )
    ).toEqual(board);
    await tap('trial-next');
    await tap('trial-return');
    await expect(clue).toBeInViewport({ ratio: 1 });
    await tap('undo-round');
    await tap('practice-syllabus');
    await expect(page.getByTestId('practice-lesson-9')).toBeVisible();
  });
});

test.describe('landscape lesson rotation', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });
  test('the selected route and current example frame fit after rotation', async ({
    page,
  }) => {
    await lessonWithHint(page, 7);
    const tap = (id: string) => page.getByTestId(id).tap();
    await tap('compare-routes');
    await tap('route-2');
    await tap('trial-example');
    await tap('trial-next');
    const example = page.getByTestId('trial-example-step');
    const frame = await example.innerText();
    await page.setViewportSize({ width: 667, height: 375 });
    await expect(example).toHaveText(frame);
    await expect(example).toBeInViewport({ ratio: 1 });
    await expectLessonButtons(
      page,
      'trial-previous',
      'trial-return',
      'route-2',
      'route-details'
    );
    await tap('trial-return');
    await expect(page.getByTestId('route-2')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await tap('route-details');
    await expect(
      page.getByRole('dialog', { name: 'Route details' })
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('route-details')).toBeFocused();
  });
});

// regression: quoridor-pawn-ink-vanishes-in-dark-theme
test('storybook integration: quoridor overhaul regression, every Hill pawn is readable on sand in the dark theme', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expectQuoridorStoryPasses(page, 'screens-games-quoridor-hill--opening');
});

// regression: quoridor-tablet-board-undersized
test('storybook integration: quoridor overhaul regression, the tablet board is centred and uses its column', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await expectQuoridorStoryPasses(
    page,
    'screens-games-quoridor-classic--opening'
  );
});

test.describe('Quoridor coordinate entry storybook integration', () => {
  test.use({ hasTouch: true });
  test('the lower edge of Coordinates opens the picker above the command bar', async ({
    page,
  }) => {
    for (const viewport of [
      { width: 390, height: 704 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(viewport);
      await expectQuoridorStoryPasses(
        page,
        'screens-games-quoridor-hill--opening'
      );
      const coordinates = page.getByRole('button', { name: 'Coordinates' });
      const button = await coordinates.boundingBox();
      if (!button) throw new Error('Expected a visible coordinate button');
      const bottom = button.y + button.height;
      await page.touchscreen.tap(button.x + button.width / 2, bottom - 1);
      await expect(
        page.getByTestId('game-session-board-precise-target')
      ).toBeVisible();
      await page.getByRole('button', { name: 'Done' }).tap();
      await expect(coordinates).toBeFocused();
      expect(await coordinates.boundingBox()).toEqual(button);
    }
  });
});

// regression: quoridor-fixed-stage-clips-wall-commit
test('storybook integration: quoridor overhaul regression, a proposed wall can be placed on the phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expectQuoridorStoryPasses(
    page,
    'screens-games-quoridor-classic--precise-coordinates'
  );
});

// regression: quoridor-precision-controls-clip-board
test('storybook integration: Quoridor phone keeps the classic board and coordinate controls visible through a wall placement', async ({
  page,
}, info) => {
  await placeByCoordinate(page, info, 'classic');
});

// regression: quoridor-hill-phone-opening-undersized
test('storybook integration: Quoridor phone keeps the hill board and coordinate controls visible through a wall placement', async ({
  page,
}, info) => {
  await placeByCoordinate(page, info, 'hill');
});

// regression: quoridor-coordinates-shift-board-region
test('storybook integration: opening Quoridor coordinates on a phone leaves the board area where it was', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expectQuoridorStoryPasses(
    page,
    'screens-games-quoridor-hill--direct-manipulation',
    'system'
  );
  const region = page.locator('[data-game-board]');
  const closed = await region.boundingBox();
  await page.getByTestId('game-session-board-coordinates').press('Enter');
  await expect(
    page.getByTestId('game-session-board-precise-target')
  ).toBeVisible();
  expect((await region.boundingBox())?.y).toBe(closed?.y);
});

async function placeByCoordinate(
  page: Page,
  info: TestInfo,
  mode: 'classic' | 'hill'
) {
  await page.setViewportSize({ width: 390, height: 844 });
  await expectQuoridorStoryPasses(
    page,
    `screens-games-quoridor-${mode}--direct-manipulation`,
    'system'
  );
  const board = page.getByTestId('game-session-board');
  const opening = await board.boundingBox();
  expect(opening?.width).toBeGreaterThanOrEqual(358);
  await expect(board).toBeInViewport({ ratio: 1 });
  await retainEvidence(info, 'opening.png', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  await page.getByTestId('game-session-board-coordinates').press('Enter');
  await page.getByRole('button', { name: 'Horizontal wall' }).click();
  const anchor = board.locator('[data-cell="d4"]');
  await anchor.click();
  await expect(anchor).toHaveAttribute('data-preview-edge-top', 'true');
  for (const target of [
    board,
    page.getByRole('button', { name: 'Done' }),
    page.getByTestId('game-session-board-precise-target'),
    page.getByTestId('game-session-board-wall-commit'),
    page.getByTestId('game-session-board-wall-cancel'),
  ])
    await expect(target).toBeInViewport({ ratio: 1 });
  const preview = await board.boundingBox();
  expect(preview?.width).toBeGreaterThanOrEqual(358);
  await retainEvidence(info, 'geometry.json', {
    body: JSON.stringify({ viewport: page.viewportSize(), opening, preview }),
    contentType: 'application/json',
  });
  await retainEvidence(info, 'wall-preview.png', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  await page.getByTestId('game-session-board-wall-commit').click();
  await expect(anchor).toHaveAttribute('data-edge-top', 'true');
  await retainEvidence(info, 'wall-placed.png', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
}
