import { expect, test } from '../../storybook/browser-test';
import { verifyStoryScenario } from './verify-story-scenario';

for (const game of ['numberlink', 'sokoban', 'word-tiles']) {
  test(`storybook integration: a damaged ${game} draft keeps saved copies reachable after rotation`, async ({
    page,
  }) => {
    await verifyStoryScenario(
      page,
      `screens-games-${game}-editor--unreadable`,
      {
        width: 320,
        height: 454,
        globals: {},
        suffix: '',
      }
    );
    await expect(page.getByTestId('content-author-stage-step')).toHaveText(
      'Recover draft'
    );
    for (const id of [
      'content-author-standing',
      'content-author-next',
      'content-open-publish',
      'content-open-copies',
      'content-preview',
      'content-author-board-unplayable',
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(0);
    }
    const recovery = page.getByRole('button', { name: 'Choose a saved copy' });
    await expect(recovery).toBeInViewport({ ratio: 1 });
    await recovery.click({ trial: true });
    await recovery.focus();
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(recovery).toBeFocused();
    await expect(recovery).toBeInViewport({ ratio: 1 });
    await recovery.press('Enter');
  });
}

// regression: builder-stories-reference-retired-hub
test('storybook integration: builder-board--puzzle and builder-details--done use the current authoring screens', async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    for (const story of [
      'screens-puzzle-packs-builder-board--puzzle',
      'screens-puzzle-packs-builder-details--done',
    ]) {
      await verifyStoryScenario(page, story, {
        width,
        height: 844,
        globals: {},
        suffix: '',
      });
    }
  }
});
