import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const SCREENS = [
  { story: 'screens-notifications-inbox--populated', title: 'Notifications' },
  { story: 'screens-profile-tab--social', title: undefined },
] as const;
const TITLED_SCREENS = [
  { story: 'screens-spaces-home--populated', title: 'Spaces' },
  ...SCREENS,
] as const;

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

type TabRow = {
  readonly list: string;
  readonly tab: Readonly<Record<string, string>>;
  readonly rule: string;
};

async function open(page: Page, story: string): Promise<void> {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
}

async function tabRow(page: Page): Promise<TabRow> {
  const list = page.getByRole('tablist');
  await expect(list).toHaveCount(1);
  const filters = page.getByRole('radiogroup');
  await expect(filters).toHaveCount(0);
  await expect(page.locator('[data-component="SegmentedControl"]')).toHaveCount(
    0
  );
  return list.evaluate((element) => {
    const look = (node: Element, keys: readonly string[]) => {
      const style = getComputedStyle(node);
      return Object.fromEntries(
        keys.map((key) => [key, style.getPropertyValue(key)])
      );
    };
    const chosen = element.querySelector('[role="tab"][aria-selected="true"]');
    if (!chosen) throw new Error('No chosen tab');
    const rule = [...chosen.querySelectorAll('*')].find(
      (node) => getComputedStyle(node).position === 'absolute'
    );
    return {
      list: JSON.stringify(
        look(element, [
          'border-bottom-width',
          'border-bottom-color',
          'background-color',
          'border-radius',
        ])
      ),
      tab: look(chosen, [
        'min-height',
        'font-size',
        'font-weight',
        'color',
        'background-color',
        'border-radius',
      ]),
      rule: rule
        ? JSON.stringify(
            look(rule, ['border-bottom-width', 'border-bottom-color'])
          )
        : '',
    };
  });
}

for (const size of SIZES) {
  test(`storybook integration: history filters the archive in place on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await open(page, 'screens-history-games--many');
    await expect(page.getByRole('tablist')).toHaveCount(0);
    const results = page.getByRole('radiogroup', {
      name: 'Show games by result',
    });
    await expect(
      results.getByRole('radio', { name: 'All', exact: true })
    ).toBeChecked();
    await expect(results.getByRole('radio', { name: 'Won 10' })).toBeVisible();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const types = page.getByRole('radiogroup', { name: 'Filter by game type' });
    await expect(types.getByRole('radio', { name: 'All games' })).toBeChecked();
    await expect(page.getByTestId('history-game-type')).toHaveAttribute(
      'data-component',
      'ChipGroup'
    );
    await expect(
      types.getByRole('radio', { name: 'All games' })
    ).toHaveAttribute('data-component', 'Chip');
    await expect(results).toHaveCount(1);
  });
  test(`storybook integration: top-level tabs use the same row on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const rows: TabRow[] = [];
    for (const screen of SCREENS) {
      await open(page, screen.story);
      rows.push(await tabRow(page));
    }
    const [first, ...rest] = rows;
    if (!first) throw new Error('No tab row');
    expect(first.rule).not.toBe('');
    for (const row of rest) expect(row).toEqual(first);
  });
}

test('storybook integration: screen titles sit at one height on desktop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const tops: number[] = [];
  for (const screen of TITLED_SCREENS) {
    await open(page, screen.story);
    const heading = page.getByRole('heading', { level: 1 }).first();
    await expect(heading).toBeVisible();
    if (screen.title) await expect(heading).toHaveText(screen.title);
    const box = await heading.boundingBox();
    if (!box) throw new Error(`No title on ${screen.story}`);
    tops.push(Math.round(box.y));
  }
  expect(new Set(tops).size).toBe(1);
});
