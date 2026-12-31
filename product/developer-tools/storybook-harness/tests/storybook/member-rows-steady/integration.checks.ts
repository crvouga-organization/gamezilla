import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const ROWS = '[data-testid^="space-member-row-"]';

async function rowHeights(page: Page, story: string): Promise<number[]> {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  return page
    .locator(`${ROWS}:visible`)
    .evaluateAll((rows) =>
      rows.map((row) => Math.round(row.getBoundingClientRect().height))
    );
}

// regression: member-rows-grow-when-presence-arrives
test('storybook integration: a member row is as tall before it is known who is here as after', async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const unknown = await rowHeights(page, 'screens-spaces-members--offline');
    const known = await rowHeights(page, 'screens-spaces-members--populated');
    expect(known.length, `${width}`).toBeGreaterThan(2);
    expect(unknown, `${width}`).toEqual(known);
  }
});
