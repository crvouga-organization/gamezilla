import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function checkRoster(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=screens-game-sessions-setup--${story}&viewMode=story`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  for (const id of ['game-session-mode', 'game-session-setup-seats']) {
    await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
  }
}

for (const size of [
  { width: 320, height: 454 },
  { width: 844, height: 390 },
]) {
  test(`storybook integration: both players see the invitation and both seats at ${size.width}×${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await checkRoster(page, 'invited-to-play');
    for (const word of ['invitation', 'accept', 'decline']) {
      await expect(
        page.getByTestId(`game-session-black-${word}`)
      ).toBeInViewport({ ratio: 1 });
    }
    await checkRoster(page, 'invitation-pending');
    await expect(page.getByTestId('game-session-startable')).toHaveText(
      'Waiting for the invited player to accept.'
    );
    await expect(page.getByTestId('game-session-start')).toBeDisabled();
    for (const word of ['startable', 'start', 'ready']) {
      await expect(page.getByTestId(`game-session-${word}`)).toBeInViewport({
        ratio: 1,
      });
    }
  });
}
