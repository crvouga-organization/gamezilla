import { radiusRole, spacing } from '@platform/ui-shared/scale';
import { controlSize, iconSize } from '@platform/ui-shared/sizes';
import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { expectUsableGeometry } from '../geometry-check';

const PERSON_LISTS = [
  'screens-friends-list--populated',
  'screens-profile-friends-tab--with-suggestions',
  'screens-spaces-share--host',
  'screens-search-people--results',
] as const;

const CARD_PAGES = [
  'screens-billing--no-subscription',
  'screens-profile-dashboard--populated',
  'screens-notifications-inbox--populated',
  'screens-friends-list--populated',
  'screens-puzzle-packs-stage--in-progress',
  'screens-profile-details--filled',
] as const;

const SETTINGS_PAGES = [
  'screens-settings-index--default',
  'screens-profile-social-privacy--default',
  'screens-privacy--privacy-choices',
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

function measureAccountIcons(icons: Element[]) {
  const visible = { checkOpacity: true, checkVisibilityCSS: true };
  function hasDrawing(mark: Element | null) {
    if (!mark?.checkVisibility(visible)) return false;
    if (mark instanceof HTMLImageElement)
      return mark.alt === '' && mark.complete && mark.naturalWidth > 0;
    if (
      !(mark instanceof SVGSVGElement) ||
      mark.getAttribute('aria-hidden') !== 'true'
    )
      return false;
    const ink = mark.getBBox();
    return ink.width > 0 && ink.height > 0;
  }

  return icons.map((icon) => {
    const row = icon.closest('[data-component="MenuRow"]');
    const title = row?.querySelector<HTMLElement>('.textRowTitle');
    if (!row || !title?.checkVisibility(visible))
      throw new Error('Missing visible account row title');
    const brand = icon.getAttribute('data-brand');
    const mark = brand ? icon.querySelector('svg, img') : icon;
    const rect = icon.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const label = title.getBoundingClientRect();
    return {
      title: title.innerText,
      art: icon.matches('svg[data-icon-family="artwork"]')
        ? icon.getAttribute('data-art')
        : null,
      brand,
      mark: mark?.getBoundingClientRect().width,
      painted: hasDrawing(mark),
      width: rect.width,
      height: rect.height,
      radius: getComputedStyle(icon).borderRadius,
      inset: rect.left - box.left,
      gap: label.left - rect.right,
      center: rect.top + rect.height / 2 - (box.top + box.height / 2),
      column: label.left,
    };
  });
}

for (const size of SIZES) {
  test(`storybook integration: sign-in methods share the account row grid on ${size.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await open(page, 'screens-account--signed-in');
    await page.evaluate(() => document.fonts.ready);
    await expectUsableGeometry(page);
    const tiles = await page
      .locator('[data-slot="row-leading"] > *')
      .evaluateAll(measureAccountIcons);
    expect(tiles.map(({ title, art, brand }) => [title, art, brand])).toEqual([
      ['Devices', 'phone', null],
      ['Sign out', 'leave', null],
      ['Sign out of all devices', 'leave', null],
      ['Passkey', 'key', null],
      ['Google', null, 'google'],
      ['Apple', null, 'apple'],
      ['Export your data', 'file-box', null],
      ['Delete account', 'wastebasket', null],
    ]);
    expect(new Set(tiles.map((tile) => tile.column)).size).toBe(1);
    for (const tile of tiles) {
      expect(tile, tile.title).toMatchObject({
        painted: true,
        width: controlSize.sm,
        height: controlSize.sm,
        radius: `${tile.brand ? radiusRole.control : radiusRole.none}px`,
        mark: tile.brand ? iconSize.md : controlSize.sm,
        inset: spacing[4],
        gap: spacing[3],
        center: 0,
      });
    }
    for (const method of ['passkey', 'apple']) {
      const connect = page
        .getByTestId(`account-sign-in-method-${method}`)
        .getByRole('button', { name: 'Connect', exact: true });
      await expect(connect).toBeInViewport({ ratio: 1 });
      await connect.click({ trial: true });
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
    let checked = 0;
    for (const story of CARD_PAGES) {
      await open(page, story);
      const { count, mismatches } = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.background = 'var(--ui-color-surface)';
        probe.style.borderColor = 'var(--ui-color-border)';
        probe.style.borderRadius = 'var(--ui-radius-card)';
        probe.style.boxShadow = 'var(--ui-elev-card)';
        document.body.append(probe);
        const { backgroundColor, borderTopColor, borderRadius, boxShadow } =
          getComputedStyle(probe);
        probe.remove();
        const cards = [
          ...document.querySelectorAll('#storybook-root *'),
        ].filter((element) => {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          return (
            box.width >= 200 &&
            box.height >= 40 &&
            style.backgroundColor === backgroundColor &&
            style.borderTopLeftRadius !== '0px' &&
            style.borderTopWidth !== '0px'
          );
        });
        const mismatches = cards
          .filter((element) => {
            const style = getComputedStyle(element);
            return (
              style.borderTopColor === borderTopColor ||
              style.borderTopLeftRadius !== borderRadius ||
              style.boxShadow !== boxShadow
            );
          })
          .map(
            (element) =>
              element.getAttribute('data-component') ?? element.className
          );
        return { count: cards.length, mismatches };
      });
      checked += count;
      expect([story, mismatches]).toEqual([story, []]);
    }
    expect(checked).toBeGreaterThan(0);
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
