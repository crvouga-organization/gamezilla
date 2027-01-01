import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

test.use({ hasTouch: true });

type Screen = readonly [width: number, height: number];

const REPLAY = 'screens-history-replay--';

async function show(page: Page, story: string, [width, height]: Screen) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${REPLAY}${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function boardWidth(page: Page, screen: Screen) {
  await show(page, 'mid-game', screen);
  const box = await page.locator('[data-board-drawing]').boundingBox();
  if (!box) throw new Error('Expected the board of the replay');
  return box.width;
}

// regression: replay-hides-which-move-is-shown
test('storybook integration: a replay says which move it shows on phones and tablets', async ({
  page,
}) => {
  for (const screen of [
    [320, 568],
    [375, 553],
    [390, 480],
    [414, 714],
    [768, 1024],
  ] as const) {
    await show(page, 'mid-game', screen);
    for (const words of ['Move 3 of 7', 'Column 4'])
      await expect(
        page
          .getByTestId('game-history-review-move')
          .getByText(words, { exact: true })
      ).toBeInViewport({ ratio: 0.99 });
  }
});

// regression: replay-board-shrinks-on-small-phones
test('storybook integration: the board of a replay uses the room of a small phone', async ({
  page,
}) => {
  let shorter = 0;
  for (const height of [480, 500, 553, 568, 570, 600]) {
    const width = await boardWidth(page, [375, height]);
    expect(width, `375x${height}`).toBeGreaterThan(shorter - 1);
    shorter = width;
  }
  expect(await boardWidth(page, [375, 553])).toBeGreaterThan(300);
});

// regression: timed-replay-hides-the-companion
test('storybook integration: the companion keeps its words beside the clock of a replayed move', async ({
  page,
}) => {
  for (const screen of [
    [320, 568],
    [375, 553],
    [375, 600],
    [414, 714],
  ] as const) {
    await show(page, 'timed-game', screen);
    await expect(
      page.getByTestId('companion-line').getByText(/Great review/)
    ).toBeInViewport({ ratio: 0.99 });
  }
});

for (const story of [
  'word-tiles-review--review-bingo-turn',
  'chess-review--slip',
]) {
  test(`storybook integration: ${story} keeps the score and explanation clear of move history`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 454 });
    await page.goto(`/iframe.html?id=screens-games-${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).toHaveAttribute(
      'data-story-ready',
      'true',
      { timeout: 15_000 }
    );
    await page.evaluate(() => document.fonts.ready);
    const line = page.getByTestId('companion-review-line');
    const heading = line.locator('[data-speech-heading]');
    const card = line.locator('[data-speech-card]');
    const explanation = line.locator('[data-speech-room] p');
    for (const [width, height] of [
      [320, 454],
      [390, 844],
      [568, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(heading).not.toBeEmpty();
      await expect(explanation).not.toBeEmpty();
      await expect(card).toBeInViewport({ ratio: 0.99 });
      await expect(explanation).toBeInViewport({ ratio: 0.99 });
    }
  });
}
