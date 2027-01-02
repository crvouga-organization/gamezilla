import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const LABELS = [
  { story: 'screens-spaces-home--populated', name: 'Hosting 2 spaces' },
  { story: 'screens-settings-index--default', name: 'Your account' },
  { story: 'screens-friends-list--populated', name: 'Playing now' },
  { story: 'screens-notifications-inbox--populated', name: /^Needs you/ },
  { story: 'screens-profile-dashboard--populated', name: 'Match stats' },
  { story: 'screens-space-home--host-choosing', name: 'Play' },
  { story: 'screens-space-home--host-choosing', name: 'Puzzles' },
  { story: 'screens-space-home--host-choosing', name: 'More' },
  { story: 'screens-matchmaking-home--ratings', name: 'Your ratings' },
  { story: 'screens-puzzle-packs-home--populated', name: 'Packs' },
] as const;

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function labelLook(
  page: Page,
  story: string,
  name: string | RegExp
): Promise<Readonly<Record<string, string>>> {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const label = page.getByRole('heading', { name, exact: true });
  await expect(label).toBeVisible();
  return label.evaluate((element) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(
      [
        'font-family',
        'font-size',
        'font-weight',
        'line-height',
        'letter-spacing',
        'color',
      ].map((key) => [key, style.getPropertyValue(key)])
    );
  });
}

for (const size of SIZES) {
  test(`storybook integration: every page labels its groups one way on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const looks: Readonly<Record<string, string>>[] = [];
    for (const label of LABELS)
      looks.push(await labelLook(page, label.story, label.name));
    const [first, ...rest] = looks;
    if (!first) throw new Error('No group label');
    for (const look of rest) expect(look).toEqual(first);
  });
}
