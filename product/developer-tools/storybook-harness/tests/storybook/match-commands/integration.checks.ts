import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const SCREENS = [
  { width: 320, height: 568 },
  { width: 390, height: 757 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

async function placesIn(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=screens-matchmaking-live-match--${story}&viewMode=story`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  const bar = page.getByRole('group', { name: 'Game actions' });
  const place = (name: string) =>
    bar.getByRole('button', { name }).boundingBox();
  return { flip: await place('Flip board'), resign: await place('Resign') };
}

for (const size of SCREENS)
  test(`storybook integration: Flip board and Resign keep their places when a draw is offered at ${size.width}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const playing = await placesIn(page, 'your-turn');
    expect(playing.flip).not.toBeNull();
    expect(playing.resign).not.toBeNull();
    expect(await placesIn(page, 'draw-offered')).toEqual(playing);
  });
