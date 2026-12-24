import { expect, test } from '../../../storybook/browser-test';
import { setCurrentStory } from '../story-channel';

test('storybook integration: a tall gallery still scrolls after the inspector workspace', async ({
  page,
}) => {
  await page.setViewportSize({ width: 599, height: 360 });
  await page.goto(
    '/iframe.html?id=tools-session-workspace--linked-document&viewMode=story'
  );
  const canvas = page.locator('#storybook-root');
  await expect(canvas).toHaveAttribute('data-story-ready', 'true');
  await setCurrentStory(page, 'product-bug-report--opened');
  await expect(canvas).toHaveAttribute('data-story-ready', 'true');
  await page.mouse.move(12, 180);
  await page.mouse.wheel(0, 360);
  await expect(page.getByTestId('bug-report-discard')).toBeInViewport({
    ratio: 1,
  });
});

test('storybook integration: all pagination controls fit a narrow table', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(
    '/iframe.html?id=product-developer-tools-datatable--states&viewMode=story'
  );
  const pager = page.getByRole('navigation', { name: 'Pagination' });
  const end = pager.getByRole('button', { name: 'End' });
  await expect(end).toBeInViewport({ ratio: 1 });
  await end.click();
  await expect(page.getByText('Page 6 of 6')).toBeVisible();
});
