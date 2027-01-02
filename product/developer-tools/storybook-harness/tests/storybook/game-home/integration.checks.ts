import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

const MODE_GROUPS = [
  {
    name: 'Play',
    choices: ['Find a match', 'Play with friends', 'Play a bot', 'Tournaments'],
  },
  {
    name: 'Puzzles',
    choices: ['Puzzle Packs', 'Puzzle Feed', 'Daily Puzzle'],
  },
  {
    name: 'More',
    choices: ['How to play', 'History and stats', 'Settings'],
  },
] as const;

async function expectArtwork(row: Locator, name: string) {
  const image = row.locator('svg[data-art]');
  await expect(image).toHaveAttribute('data-art', name);
  await expect(image).toHaveAttribute('aria-hidden', 'true');
  await expect(image.locator('image')).toHaveCount(0);
  await expect(image).toBeVisible();
  await expect(image.locator('path').first()).toBeAttached();
}

async function expectModeLayout(modes: Locator) {
  const rows = await modes.locator('button[data-mode]').evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect();
      const icon = button.querySelector('svg[data-art]');
      const title = button.querySelector('.textHeading, .textLabel');
      if (!icon || !title) throw new Error('Missing mode icon or title');
      const gap = Number.parseFloat(getComputedStyle(button).columnGap);
      const range = document.createRange();
      range.selectNodeContents(title);
      const label = range.getBoundingClientRect();
      return {
        group: button.getAttribute('data-group') ?? '',
        height: box.height,
        dx: label.left - icon.getBoundingClientRect().right - gap,
        dy: label.y + label.height / 2 - (box.y + box.height / 2),
      };
    })
  );
  for (const row of rows) {
    expect(Math.abs(row.dx)).toBeLessThanOrEqual(1);
    expect(Math.abs(row.dy)).toBeLessThanOrEqual(2);
  }
  const play = rows.find((row) => row.group === 'play');
  const support = rows.find((row) => row.group === 'support');
  if (!play || !support) throw new Error('Missing play or support buttons');
  expect(support.height).toBeLessThan(play.height);
  expect(support.height).toBeGreaterThanOrEqual(44);
}

async function verifyModeMenu(page: Page, info: TestInfo, width: number) {
  await verifyStoryScenario(page, 'screens-space-home--host-choosing', {
    width,
    height: width === 470 ? 1133 : width === 390 ? 844 : 800,
    suffix: '',
    globals: { spaceViewpoint: 'host' },
  });
  const modes = page.getByTestId('space-modes');
  for (const group of MODE_GROUPS) {
    const region = modes.getByRole('region', { name: group.name, exact: true });
    await expect(region.getByRole('button')).toHaveText([...group.choices]);
    for (const name of group.choices) {
      await expect(
        region.getByRole('button', { name, exact: true })
      ).toBeVisible();
    }
  }
  await expectModeLayout(modes);
  await expectArtwork(
    modes.getByRole('button', { name: 'Play with friends', exact: true }),
    'handshake'
  );
  await expectArtwork(
    modes.getByRole('button', { name: 'Play a bot', exact: true }),
    'robot'
  );
  await page.screenshot({
    path: info.outputPath(`space-modes-${width}.png`),
    animations: 'disabled',
  });
}

// regression: game-home-retired-menu-labels
test('storybook integration: direct space mode menu at 390px', async ({
  page,
}, info) => {
  await verifyModeMenu(page, info, 390);
});

test('storybook integration: direct space mode menu at 470px', async ({
  page,
}, info) => {
  await verifyModeMenu(page, info, 470);
});

test('storybook integration: direct space mode menu at 1280px', async ({
  page,
}, info) => {
  await verifyModeMenu(page, info, 1280);
});

async function expectChoiceInReach(choice: Locator) {
  await expect(choice).toBeFocused();
  await expect(choice).toBeInViewport({ ratio: 1 });
  const clearance = await choice.evaluate((button) => {
    const scroll = button.closest('[data-component="ScrollView"]');
    const viewport = scroll
      ? scroll.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight };
    const box = button.getBoundingClientRect();
    const style = getComputedStyle(button);
    const ring =
      Number.parseFloat(style.outlineWidth) +
      Number.parseFloat(style.outlineOffset);
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2
    );
    return {
      above: box.top - ring - viewport.top,
      below: viewport.bottom - box.bottom - ring,
      reachable: button.contains(hit),
    };
  });
  expect(clearance.above).toBeGreaterThanOrEqual(0);
  expect(clearance.below).toBeGreaterThanOrEqual(0);
  expect(clearance.reachable).toBe(true);
}

async function tabToLastModes(page: Page) {
  await page.getByTestId('space-mode-classroom').focus();
  for (const id of ['space-mode-history', 'space-mode-settings']) {
    await page.keyboard.press('Tab');
    await expectChoiceInReach(page.getByTestId(id));
  }
}

for (const [width, height] of [
  [320, 568],
  [568, 320],
  [667, 375],
] as const) {
  test(`storybook integration: space home keeps modes reachable after dismissing Return to game at ${width}x${height}`, async ({
    page,
  }) => {
    await verifyStoryScenario(page, 'screens-space-home--with-return-to-game', {
      width,
      height,
      suffix: '',
      globals: { spaceViewpoint: 'host' },
    });
    const card = page.locator('[data-component="ReturnToGame"]');
    await expect(
      card.getByRole('button', { name: 'Return to your game' })
    ).toBeVisible();
    await page.getByTestId('toast-dismiss').click();
    await expect(card).toHaveCount(0);
    await tabToLastModes(page);
    await page.getByTestId('space-mode-settings').click({ trial: true });
  });
}
