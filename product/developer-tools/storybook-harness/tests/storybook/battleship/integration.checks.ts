import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';
import { captureBattleEvidence, openBattleStory } from './evidence';
import { measureTargeting } from './responsiveness';

test.use({
  video: 'retain-on-failure',
  trace: 'retain-on-failure',
  hasTouch: true,
});

test('storybook integration: Battleship keeps dual fleets and shot analysis visible on a short tablet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 879, height: 720 });
  await openBattleStory(page, 'screens-games-battleship-review--recorded-game');
  const grids = page.locator('[data-panel] [data-board-theme="battleship"]');
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const compare = button('Review shots');
  const expectFleets = async () => {
    await expect(grids).toHaveCount(2);
    for (const grid of await grids.all()) {
      await expect(grid).toBeInViewport({ ratio: 1 });
      const rect = await grid.boundingBox();
      expect(rect?.width).toBeGreaterThan(230);
      expect(rect?.height).toEqual(rect?.width);
    }
    await expect(compare).toBeInViewport({ ratio: 1 });
    expect((await compare.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  };
  await expectFleets();
  await page.getByTestId('game-history-review-last').press('Enter');
  await expectFleets();
  await button('First shot').tap();
  await button('Analyze shot').tap();
  for (const [width, height] of [
    [879, 720],
    [768, 768],
    [879, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByText(/Relative density/)).toBeInViewport({
      ratio: 1,
    });
    await expectFleets();
  }
  await compare.tap();
  const dialog = page.getByRole('dialog', { name: 'Shot comparison' });
  await expect(dialog).toContainText('Round 1 · Blue fleet · Single · F2 hit');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expectFleets();
});

for (const height of [650, 768]) {
  test(`storybook integration: Battleship replay keeps the board and shot controls together at 1024×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height });
    await openBattleStory(
      page,
      'screens-games-battleship-review--recorded-game'
    );
    await page.getByTestId('game-history-review-last').press('Enter');
    const grid = page.locator(
      '[data-panel][data-shown="true"] [data-board-theme="battleship"]'
    );
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const compare = button('Review shots');
    await expect(button('Analyze shot')).toBeInViewport({ ratio: 1 });
    await expect(compare).toBeInViewport({ ratio: 1 });
    await expect(grid).toBeInViewport({ ratio: 1 });
    const before = await grid.boundingBox();
    expect(before?.width).toBeGreaterThan(300);
    await button('First shot').press('Enter');
    await button('Analyze shot').press('Enter');
    await expect(page.getByText(/Relative density/)).toBeInViewport({
      ratio: 1,
    });
    await expect(compare).toBeInViewport({ ratio: 1 });
    expect(await grid.boundingBox()).toEqual(before);
    await compare.tap();
    const dialog = page.getByRole('dialog', { name: 'Shot comparison' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      'Round 1 · Blue fleet · Single · F2 hit'
    );
    await expect(dialog).toContainText('1 hit · 0 misses · 0 sunk');
    await expect(dialog).toContainText('No shots fired');
    await expect(dialog).not.toContainText(/G10|Destroyer|Round 33/);
  });
}

test('storybook integration: Battleship compares both hit rates above the result controls throughout replay', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBattleStory(
    page,
    'screens-games-battleship-board--won-against-a-bot'
  );
  const rates = page.getByText(/^Hit rate · Blue/);
  const shot = page.getByText(/^Shot \d+ of 33/);
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await expect(shot).toContainText('Shot 33 of 33');
  await expect(rates).toHaveText('Hit rate · Blue 100% · Red 0%');
  await expect(shot).toBeInViewport({ ratio: 1 });
  await expect(rates).toBeInViewport({ ratio: 1 });
  await expect(button('Play again')).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      rates.evaluate((line) => {
        const { x, bottom, width } = line.getBoundingClientRect();
        return line.contains(
          document.elementFromPoint(x + width / 2, bottom - 1)
        );
      })
    )
    .toBe(true);
  await button('First shot').tap();
  await expect(rates).toHaveText('Hit rate · Blue 100% · Red no shots');
  await expect(shot).toContainText('Shot 1 of 33');
  await button('Analyze shot').tap();
  await expect(page.getByText('Red fleet · No shots fired')).toBeVisible();
  await button('Final position').press('Enter');
  const red = page.getByText(/^Red fleet · 0% accuracy/);
  await red.scrollIntoViewIfNeeded();
  await expect(red).toBeInViewport({ ratio: 1 });
  await expect(red).toContainText('Shots 16 · Hits 0 · Misses 16');
  await button('Hide analysis').tap();
  await expect(rates).toHaveText('Hit rate · Blue 100% · Red 0%');
  for (const size of [
    { width: 320, height: 454 },
    { width: 568, height: 320 },
  ]) {
    await page.setViewportSize(size);
    await rates.scrollIntoViewIfNeeded();
    await expect(shot).toBeInViewport({ ratio: 1 });
    await expect(rates).toBeInViewport({ ratio: 1 });
  }
});

const screens = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
const stories = [
  'setup--empty',
  'setup--arrange-full-fleet',
  'setup--refused-off-board',
  'setup--locked',
  'board--opening',
  'board--correct-target-before-firing',
  'board--fire-a-shot',
  'board--hit-a-ship',
  'board--sink-a-ship',
  'board--sink-the-fleet',
  'board--sunk-by-rival',
  'board--waiting-for-opponent',
  'board--watching',
  'board--lost',
];

for (const viewport of screens)
  for (const story of stories)
    test(`storybook integration: battleship ${story} ${viewport.width}/dark`, async ({
      page,
    }, info) => {
      if (story === 'board--opening') test.slow();
      await page.setViewportSize(viewport);
      const errors = await openBattleStory(
        page,
        `screens-games-battleship-${story}`,
        info
      );
      if (story === 'board--fire-a-shot') {
        const impact = page
          .getByTestId('game-session-board-target-e5')
          .locator('span')
          .first();
        await expect(impact).toHaveAttribute('aria-hidden', 'true');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect(impact).toHaveCSS('animation-name', /settle/);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(impact).toHaveCSS('animation-name', 'none');
      }
      await captureBattleEvidence(page, info);
      if (story === 'board--opening') await measureTargeting(page, info);
      expect(errors).toEqual([]);
      await info.attach('task-evidence-limits', {
        body: JSON.stringify({
          story,
          viewport,
          result: 'Storybook production component and native play completed',
          limits:
            'Component fixture evidence. Does not establish live multiplayer transport, persisted setup, or recovery in the running app. Native play may use synthesized touch; hasTouch alone is not physical touch evidence.',
        }),
        contentType: 'application/json',
      });
    });

for (const width of [390, 1280]) {
  for (const story of [
    'screens-games-battleship-setup--partial',
    'screens-games-battleship-board--your-turn',
    'games-shared-game-tile--motifs',
  ]) {
    test(`battleship material review ${story} ${width}`, async ({
      page,
    }, info) => {
      await verifyStoryScenario(page, story, {
        width,
        height: width === 390 ? 844 : 800,
        globals: {},
        suffix: '',
      });
      await page.screenshot({
        path: info.outputPath(`${story}--${width}-dark.png`),
        fullPage: story === 'games-shared-game-tile--motifs',
        animations: 'disabled',
      });
      if (story === 'games-shared-game-tile--motifs') {
        for (const size of ['md', 'hero']) {
          const icon = page.locator(
            `[data-motif="fleet"][data-size="${size}"]`
          );
          await expect(icon).toBeVisible();
          await icon.screenshot({
            path: info.outputPath(`fleet-${size}-${width}.png`),
          });
        }
      }
    });
  }
}
