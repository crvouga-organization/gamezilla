import type { Locator } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

const screens = [
  {
    story: 'screens-game-home--classic-quoridor',
    name: 'main-menu',
    controls: ['game-choice-multiplayer', 'game-choice-vs-human'],
  },
  {
    story: 'screens-matchmaking-home--king-of-the-hill',
    name: 'match-making',
    controls: ['multiplayer-find'],
  },
];

for (const screen of screens) {
  test(`Quoridor game-mode-setup ${screen.name}`, async ({ page }, info) => {
    await verifyStoryScenario(page, screen.story, {
      width: 390,
      height: 844,
      globals: {},
      suffix: '',
    });
    await expect(page.getByTestId('space-title')).toContainText('Quoridor');
    for (const handle of screen.controls)
      await expect(page.getByTestId(handle)).toBeVisible();
    const mode = page.getByRole('radio', { name: 'King of the Hill' });
    if (screen.name === 'main-menu') await expect(mode).toHaveCount(0);
    else await expect(mode).toBeChecked();
    await page.screenshot({
      path: info.outputPath(`${screen.name}.png`),
      animations: 'disabled',
    });
  });
}

// regression: game-sessions-hill-story-without-mode
test('Quoridor game-mode-setup game-sessions', async ({ page }, info) => {
  await verifyStoryScenario(
    page,
    'screens-game-sessions-home--king-of-the-hill',
    {
      width: 390,
      height: 844,
      globals: {},
      suffix: '',
    }
  );
  await expect(page.getByTestId('space-title')).toContainText('Quoridor');
  await expect(page.getByTestId('game-session-create')).toBeVisible();
  await expect(
    page.getByRole('radio', { name: 'King of the Hill' })
  ).toBeChecked();
  await page.screenshot({
    path: info.outputPath('game-sessions.png'),
    animations: 'disabled',
  });
});

test('setup keeps the cover, title and help aligned across destinations', async ({
  page,
}) => {
  const viewport = { width: 390, height: 844, globals: {}, suffix: '' };
  await verifyStoryScenario(
    page,
    'screens-space-home--host-choosing',
    viewport
  );
  const heading = page.getByText('Pick a game', { exact: true });
  await expect(heading).toHaveCount(1);
  expect(
    await heading.evaluate(
      (el) => el.closest('section')?.getBoundingClientRect().width
    )
  ).toBeLessThanOrEqual(1);
  let reference: readonly string[] | undefined;
  for (const story of [
    'game-home--shared-choices',
    'game-sessions-home--no-game',
    'game-sessions-home--play-bot',
    'matchmaking-home--word-tiles-three',
    'history-tournaments--new-round-robin',
    'puzzles-setup--ready',
    'game-sessions-setup--friends-and-bots',
    'game-sessions-setup--bot-table-many-bots',
  ]) {
    await verifyStoryScenario(page, 'screens-' + story, viewport);
    const header = page.locator('[data-layout="hero"]');
    await expect(header.getByRole('button')).toBeVisible();
    const layout = await header.evaluate((el) =>
      [
        el,
        el.firstElementChild,
        el.querySelector('h1'),
        el.querySelector('button'),
      ].map((node) => {
        if (!node) throw new Error('Missing setup header element');
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height, getComputedStyle(node).fontSize].join(',');
      })
    );
    reference ??= layout;
    expect(layout, story).toEqual(reference);
  }
});

test('the seat editor keeps every holder option in view', async ({ page }) => {
  await verifyStoryScenario(
    page,
    'screens-game-sessions-setup--friends-and-bots',
    {
      width: 390,
      height: 844,
      globals: {},
      suffix: '',
    }
  );
  const trigger = page.getByTestId('game-session-red-holder');
  await trigger.click();
  await expect(page.getByTestId('game-session-red-take')).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByTestId('game-session-red-close')).toBeInViewport({
    ratio: 1,
  });
});

const phone = { width: 390, height: 844, globals: {}, suffix: '' };

test('setup settings open inline with no nested cards', async ({ page }) => {
  for (const [story, toggle] of [
    ['puzzles-setup--ready', 'puzzle-more-settings'],
    ['history-tournaments--new-round-robin', 'tournament-settings'],
  ] as const) {
    await verifyStoryScenario(page, 'screens-' + story, phone);
    const settings = page.locator('[data-settings="inline"]').first();
    await expect(settings.getByTestId(toggle)).toBeVisible();
    await settings.getByTestId(toggle).click();
    await expect(
      settings.locator('button[aria-expanded="true"]').first()
    ).toBeVisible();
    await expect(settings.locator('.cardPaint')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('game rules are visible without opening settings', async ({ page }) => {
  for (const story of [
    'games-light-cycles-stage-variants--arena-picker',
    'games-pong-stage--court-picker',
  ]) {
    await verifyStoryScenario(page, 'screens-' + story, phone);
    await expect(page.getByTestId('game-session-options')).toHaveCount(0);
    await expect(page.getByTestId('game-session-setup-seats')).toHaveCount(0);
    await expect(page.getByTestId('game-session-setup-options')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('registration actions use the full mobile column', async ({ page }) => {
  await verifyStoryScenario(
    page,
    'screens-history-tournaments--registration-as-host',
    phone
  );
  await page.getByRole('button', { name: 'Go back' }).click();
  const header = await page.locator('[data-layout="hero"]').boundingBox();
  for (const id of [
    'tournament-start',
    'tournament-leave',
    'tournament-close',
  ]) {
    const action = page.getByTestId(id);
    await expect(action).toBeVisible();
    expect((await action.boundingBox())?.width).toBe(header?.width);
    expect(
      await action.evaluate((el) => el.closest('.cardPaint') === null)
    ).toBe(true);
  }
});

test('preset help stays attached to the question inside the clock picker', async ({
  page,
}) => {
  await verifyStoryScenario(
    page,
    'screens-matchmaking-home--fleet-presets',
    phone
  );
  await page.getByTestId('multiplayer-clock-select').click();
  const trigger = page.getByTestId('multiplayer-preset-guide');
  await trigger.click();
  const help = page.locator('[data-component="HelpPopover"]');
  await expect(help).toBeInViewport({ ratio: 1 });
  const box = await help.boundingBox();
  const anchor = await trigger.boundingBox();
  if (!box || !anchor) throw new Error('Missing preset help or anchor');
  await expect(help).toHaveAttribute('data-side', 'bottom');
  const pointer = await help.evaluate((el) => ({
    offset: parseFloat(getComputedStyle(el, '::after').left),
    mask:
      el.previousElementSibling &&
      getComputedStyle(el.previousElementSibling).maskImage,
  }));
  expect(pointer.mask).toContain('radial-gradient');
  expect(
    Math.abs(box.x + pointer.offset - anchor.x - anchor.width / 2)
  ).toBeLessThan(3);
  expect(box.y - anchor.y - anchor.height).toBeLessThanOrEqual(10);
  expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
  expect(anchor.x + anchor.width / 2).toBeGreaterThan(box.x);
  expect(anchor.x + anchor.width / 2).toBeLessThan(box.x + box.width);
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

async function hiddenEdges(label: Locator): Promise<readonly string[]> {
  return label.evaluate((bubble) => {
    const { left, top, right, bottom } = bubble.getBoundingClientRect();
    const middle = [(left + right) / 2, (top + bottom) / 2] as const;
    const edges = {
      left: [left + 6, middle[1]],
      right: [right - 6, middle[1]],
      top: [middle[0], top + 6],
      bottom: [middle[0], bottom - 6],
    } as const;
    bubble.style.pointerEvents = 'auto';
    return Object.entries(edges).flatMap(([edge, [x, y]]) =>
      bubble.contains(document.elementFromPoint(x, y)) ? [] : [edge]
    );
  });
}

test('help labels show whole beside their column and over an open picker', async ({
  page,
}) => {
  await verifyStoryScenario(page, 'screens-matchmaking-home--find-timed', {
    width: 1440,
    height: 900,
    globals: {},
    suffix: '',
  });
  await page.getByTestId('multiplayer-guide').hover();
  const guide = page.getByRole('tooltip', { name: 'How it works' });
  await expect(guide).toBeVisible();
  expect(await hiddenEdges(guide)).toEqual([]);
  await page.getByTestId('multiplayer-clock-select').click();
  await page.getByTestId('multiplayer-clock-guide').hover();
  const clock = page.getByRole('tooltip', {
    name: 'Time controls and ratings',
  });
  await expect(clock).toBeVisible();
  expect(await hiddenEdges(clock)).toEqual([]);
});

test('a long guide centers and scrolls on a short screen', async ({ page }) => {
  await verifyStoryScenario(
    page,
    'screens-matchmaking-home--fleet-presets',
    phone
  );
  await page.getByTestId('multiplayer-clock-select').click();
  await page.setViewportSize({ width: 390, height: 360 });
  await page.getByTestId('multiplayer-clock-guide').click();
  const guide = page.locator('[data-component="HelpPopover"]');
  await expect(guide).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => guide.evaluate((el) => el.scrollHeight > el.clientHeight))
    .toBe(true);
  const rect = await guide.boundingBox();
  if (!rect) throw new Error('Missing help');
  expect(rect.y + rect.height / 2).toBeCloseTo(180, 0);
  expect(rect.x + rect.width / 2).toBeCloseTo(195, 0);
});
test('seat tags share the name line at narrow and wide widths', async ({
  page,
}) => {
  for (const width of [320, 390, 1440]) {
    await verifyStoryScenario(
      page,
      'screens-game-sessions-setup--long-content',
      {
        width,
        height: 844,
        globals: {},
        suffix: '',
      }
    );
    const row = page.getByTestId('game-session-white-choices');
    const positions = await row.evaluate((el) => {
      const rect = (part: string) => {
        const node = el.querySelector(
          '[data-testid="game-session-white-' + part + '"]'
        );
        if (!node) throw new Error('Missing seat ' + part);
        return node.getBoundingClientRect();
      };
      const center = (box: DOMRect) => box.y + box.height / 2;
      const name = rect('person');
      const host = rect('host');
      const you = rect('you');
      return {
        hostOffset: Math.abs(center(host) - center(name)),
        youOffset: Math.abs(center(you) - center(name)),
        fits:
          you.right <= el.getBoundingClientRect().right &&
          host.right <= you.left,
      };
    });
    expect(positions.hostOffset).toBeLessThanOrEqual(1);
    expect(positions.youOffset).toBeLessThanOrEqual(1);
    expect(positions.fits).toBe(true);
    await row.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row).toBeFocused();
  }
});
