import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const SCREENS = [
  { story: 'screens-spaces-home--with-stopped-spaces', title: 'Spaces' },
  { story: 'screens-notifications-inbox--populated', title: 'Notifications' },
  { story: 'screens-profile-tab--social', title: undefined },
  { story: 'screens-history-games--many', title: undefined },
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

async function tabRow(page: Page, story: string): Promise<TabRow> {
  const list = page.getByRole('tablist');
  await expect(list).toHaveCount(1);
  const filters = page.getByRole('radiogroup');
  if (story === 'screens-history-games--many') {
    await expect(list).toHaveAccessibleName('Show games by result');
    await expect(filters).toHaveCount(1);
    await expect(filters).toHaveAccessibleName('Filter by game type');
    await expect(
      filters.getByRole('radio', { name: 'All games' })
    ).toBeChecked();
  } else {
    await expect(filters).toHaveCount(0);
  }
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
  test(`storybook integration: every top-level screen uses the one tab row on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const rows: TabRow[] = [];
    for (const screen of SCREENS) {
      await open(page, screen.story);
      rows.push(await tabRow(page, screen.story));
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
  for (const screen of SCREENS.slice(0, 3)) {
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
