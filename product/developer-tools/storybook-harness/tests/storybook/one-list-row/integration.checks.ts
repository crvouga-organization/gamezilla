import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const PERSON_LISTS = [
  'screens-friends-list--populated',
  'screens-profile-friends-tab--with-suggestions',
  'screens-spaces-share--host',
  'screens-search-people--results',
] as const;

const CARD_PAGES = [
  'screens-billing--free-plan',
  'screens-profile-dashboard--populated',
  'screens-notifications-inbox--populated',
  'screens-friends-list--populated',
  'screens-puzzle-packs-stage--in-progress',
  'screens-profile-details--filled',
] as const;

const SETTINGS_PAGES = [
  'screens-settings-index--default',
  'screens-profile-social-privacy--default',
  'screens-privacy--no-export',
] as const;

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function open(page: Page, story: string): Promise<void> {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
}

type RowLook = {
  avatar: number;
  title: string;
  height: number;
  shortOfLine: number;
  inset: number;
};

async function personRows(page: Page, roster: boolean): Promise<RowLook[]> {
  const people = roster
    ? page
        .getByRole('dialog', { name: 'People in this space' })
        .locator('[data-component="ListItem"]')
    : page.locator('[data-component="MenuRow"]:has([data-component="Avatar"])');
  if (roster) {
    const faces = people.locator(
      '[data-component="ParticipantColorRing"] [data-component="Avatar"]'
    );
    await expect(faces).toHaveCount(3);
    for (const face of await faces.all()) await expect(face).toBeVisible();
  }
  return people.evaluateAll(measureRows, roster);
}

function measureRows(rows: Element[], withRing: boolean): RowLook[] {
  return rows
    .map((row) => {
      const face = [...row.querySelectorAll('[data-component="Avatar"]')].find(
        (node) => !node.closest('[data-component="AvatarGroup"]')
      );
      const avatar = withRing
        ? face?.closest('[data-component="ParticipantColorRing"]')
        : face;
      return { row, avatar };
    })
    .filter(
      ({ row, avatar }) =>
        avatar != null && row.getBoundingClientRect().height > 0
    )
    .map(({ row, avatar }) => {
      const insetOf = (lead: Element): number => {
        let panel = lead.parentElement;
        for (
          let depth = 0;
          depth < 16 &&
          panel &&
          getComputedStyle(panel).backgroundColor === 'rgba(0, 0, 0, 0)';
          depth += 1
        ) {
          panel = panel.parentElement;
        }
        return Math.round(
          lead.getBoundingClientRect().left -
            (panel?.getBoundingClientRect().left ?? 0)
        );
      };
      const lineEnd = (box: Element): number => {
        const holder = box.parentElement;
        if (!holder) return 0;
        const style = getComputedStyle(holder);
        return (
          holder.getBoundingClientRect().right -
          Number.parseFloat(style.paddingRight) -
          Number.parseFloat(style.borderRightWidth)
        );
      };
      const title = row.querySelector('.textRowTitle');
      const style = title ? getComputedStyle(title) : undefined;
      return {
        avatar: Math.round(avatar?.getBoundingClientRect().width ?? 0),
        title: style
          ? `${style.fontFamily} ${style.fontSize} ${style.fontWeight}`
          : 'none',
        height: Math.round(row.getBoundingClientRect().height),
        shortOfLine: Math.round(
          lineEnd(row) - row.getBoundingClientRect().right
        ),
        inset: avatar ? insetOf(avatar) : -1,
      };
    });
}

async function settingsRow(
  page: Page
): Promise<{ title: string; inset: number }> {
  await open(page, 'screens-settings-index--default');
  return page
    .locator('[data-component="MenuRow"]:has([data-slot="row-leading"])')
    .first()
    .evaluate((row) => {
      const title = row.querySelector('.textRowTitle');
      const lead = row.querySelector('[data-slot="row-leading"] > *');
      const style = title ? getComputedStyle(title) : undefined;
      let panel = lead?.parentElement ?? null;
      for (
        let depth = 0;
        depth < 16 &&
        panel &&
        getComputedStyle(panel).backgroundColor === 'rgba(0, 0, 0, 0)';
        depth += 1
      ) {
        panel = panel.parentElement;
      }
      return {
        title: style
          ? `${style.fontFamily} ${style.fontSize} ${style.fontWeight}`
          : 'none',
        inset: Math.round(
          (lead?.getBoundingClientRect().left ?? 0) -
            (panel?.getBoundingClientRect().left ?? 0)
        ),
      };
    });
}

for (const size of SIZES) {
  test(`storybook integration: sign-in methods share the account row grid on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await open(page, 'screens-account--signed-in');
    const tiles = await page
      .locator(
        '[data-slot="row-leading"] > :is([data-component="Icon"], [data-component="BrandIcon"])'
      )
      .evaluateAll((icons) =>
        icons.map((icon) => {
          const rect = icon.getBoundingClientRect();
          const title = icon
            .closest('[data-component="MenuRow"]')
            ?.querySelector('.textRowTitle');
          return {
            brand: icon.hasAttribute('data-brand'),
            mark: icon.querySelector('svg, img')?.getBoundingClientRect().width,
            width: rect.width,
            height: rect.height,
            radius: getComputedStyle(icon).borderRadius,
            gap: (title?.getBoundingClientRect().left ?? 0) - rect.right,
          };
        })
      );
    expect(tiles.some((tile) => !tile.brand)).toBe(true);
    expect(tiles.filter((tile) => tile.brand)).toHaveLength(2);
    for (const tile of tiles) {
      expect(tile).toMatchObject({
        width: 36,
        height: 36,
        radius: '8px',
        gap: 12,
      });
      if (tile.brand) expect(tile.mark).toBe(20);
    }
  });

  test(`storybook integration: account and settings use the same section spacing on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const story of ['screens-account--signed-in', ...SETTINGS_PAGES]) {
      await open(page, story);
      const gaps = await page
        .locator(
          '[data-component="ScreenColumn"] > [data-component="MenuSection"] + [data-component="MenuSection"]'
        )
        .evaluateAll((sections) =>
          sections.map((section) =>
            Math.round(
              section.getBoundingClientRect().top -
                (section.previousElementSibling?.getBoundingClientRect()
                  .bottom ?? 0)
            )
          )
        );
      expect([story, ...new Set(gaps)]).toEqual([
        story,
        size.name === 'phone' ? 16 : 24,
      ]);
    }
  });

  test(`storybook integration: lists of people use full-width settings rows with a 40px portrait on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const settings = await settingsRow(page);
    for (const story of PERSON_LISTS) {
      await open(page, story);
      const roster = story === 'screens-spaces-share--host';
      const rows = await personRows(page, roster);
      if (roster) expect(rows).toHaveLength(3);
      expect([story, rows.length > 0]).toEqual([story, true]);
      for (const row of rows) {
        expect([story, row.avatar, row.title, row.inset]).toEqual([
          story,
          40,
          settings.title,
          settings.inset,
        ]);
        expect(row.height).toBeGreaterThanOrEqual(52);
        expect([story, row.shortOfLine]).toEqual([story, 0]);
      }
    }
  });

  test(`storybook integration: every card on a page wears the one raised paint, never the hairline, on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const story of CARD_PAGES) {
      await open(page, story);
      const hairlines = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.background = 'var(--ui-color-surface)';
        probe.style.borderColor = 'var(--ui-color-border)';
        document.body.append(probe);
        const surface = getComputedStyle(probe).backgroundColor;
        const hairline = getComputedStyle(probe).borderTopColor;
        probe.remove();
        return [...document.querySelectorAll('#storybook-root *')]
          .filter((element) => {
            const style = getComputedStyle(element);
            const box = element.getBoundingClientRect();
            return (
              box.width >= 200 &&
              box.height >= 40 &&
              style.backgroundColor === surface &&
              style.borderTopLeftRadius === '12px' &&
              style.borderTopWidth !== '0px' &&
              style.borderTopColor === hairline
            );
          })
          .map(
            (element) =>
              element.getAttribute('data-component') ?? element.className
          );
      });
      expect([story, hairlines]).toEqual([story, []]);
    }
  });
}

test('storybook integration: the Friends heading and live room fit on a narrow phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, 'screens-app-friends--some-friends-playing');
  const room = page.getByText('Hosting Friday game night', { exact: true });
  await expect(room).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const label of [
    page.getByRole('heading', { name: 'Friends', exact: true }),
    room,
  ]) {
    await expect(label).toBeVisible();
    const fits = await label.evaluate(
      (node) =>
        node.scrollWidth <= node.clientWidth + 1 &&
        node.scrollHeight <= node.clientHeight + 1
    );
    expect(fits).toBe(true);
  }
});

test('storybook integration: a sub-page keeps its action beside its title in the bar, never alone on an empty row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'screens-friends-list--populated');
  const action = page.getByRole('button', { name: 'Find friends' });
  await expect(action).toBeVisible();
  await expect(
    page.locator('[data-component="AppBar"]').getByRole('button', {
      name: 'Find friends',
    })
  ).toBeVisible();
  await expect(page.locator('[data-component="ScreenBaseHeader"]')).toHaveCount(
    0
  );
});

test('storybook integration: every settings-style page labels its groups in the side column on desktop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const story of SETTINGS_PAGES) {
    await open(page, story);
    const aside = await page
      .locator('[data-component="MenuSection"][data-layout="aside"]')
      .count();
    expect([story, aside >= 2]).toEqual([story, true]);
  }
});

/** The height of every row that names someone, with its name and before the name has arrived. */
function heightsWithoutNames(
  rows: Element[]
): { full: number; bare: number }[] {
  return rows.flatMap((row) => {
    const title = row.querySelector('.textRowTitle');
    if (!title?.textContent) return [];
    const full = row.getBoundingClientRect().height;
    const words = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    const texts: Node[] = [];
    while (words.nextNode() && texts.length < 32) texts.push(words.currentNode);
    for (const text of texts) text.nodeValue = '';
    return [{ full, bare: row.getBoundingClientRect().height }];
  });
}

// regression: rows-shrink-until-a-name-arrives
test('storybook integration: a row keeps its height while the name in it is on its way', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 757 });
  for (const story of [
    'screens-game-sessions-setup--guest-seated',
    'screens-friends-list--populated',
    'screens-search-people--results',
  ]) {
    await open(page, story);
    const heights = await page
      .locator('[data-component="MenuRow"]:has([data-component="Avatar"])')
      .evaluateAll(heightsWithoutNames);
    expect([story, heights.length > 0]).toEqual([story, true]);
    for (const row of heights)
      expect([story, row.bare]).toEqual([story, row.full]);
  }
});
