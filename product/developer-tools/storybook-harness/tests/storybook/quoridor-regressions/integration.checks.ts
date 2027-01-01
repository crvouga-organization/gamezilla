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
