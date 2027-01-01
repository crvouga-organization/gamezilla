// @io-wall-ok network
import { readFileSync } from 'node:fs';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { verifyStoryScenario } from '../verify-story-scenario';

async function expectArtwork(row: Locator, name: string) {
  const image = row.locator('img');
  const expected = readFileSync(
    new URL(
      `../../../../../../platform/ui/ui-client/assets/illustrations/${name}.webp`,
      import.meta.url
    )
  );
  await expect(image).toHaveAttribute('src', /^data:image\/webp;base64,/);
  const actual = await image.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const body = await (await fetch(el.currentSrc)).arrayBuffer();
    return { width: el.naturalWidth, bytes: Array.from(new Uint8Array(body)) };
  });
  expect(actual.width).toBe(96);
  expect(Buffer.from(actual.bytes).equals(expected)).toBe(true);
}

async function expectMenuLayout(list: Locator) {
  const rows = await list.getByRole('button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect();
      const icon = button.querySelector('img');
      const title = button.querySelector('.textHeading');
      if (!icon || !title) throw new Error('Missing menu icon or title');
      const gap = Number.parseFloat(getComputedStyle(button).columnGap);
      const range = document.createRange();
      range.selectNodeContents(title);
      const label = range.getBoundingClientRect();
      return {
        top: box.top,
        bottom: box.bottom,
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
  const [first, second, lastPlay, support] = rows;
  if (!first || !second || !lastPlay || !support)
    throw new Error('Missing play or support buttons');
  expect(support.height).toBeLessThan(lastPlay.height);
  expect(support.height).toBeGreaterThanOrEqual(44);
  expect(support.top - lastPlay.bottom).toBe(second.top - first.bottom);
}

async function verifyMenu(page: Page, info: TestInfo, width: number) {
  await verifyStoryScenario(page, 'screens-game-home--shared-choices', {
    width,
    height: width === 470 ? 1133 : width === 390 ? 844 : 800,
    suffix: '',
    globals: { spaceViewpoint: 'host' },
  });
  const menu = page.getByTestId('game-choices');
  const list = menu.getByRole('list');
  const choices = [
    'Find a match',
    'Play with friends',
    'Play against bots',
    'History and stats',
    'How to play',
    'Settings',
  ];
  await expect(list.locator('[data-component="GameMenuChoice"]')).toHaveText(
    choices
  );
  for (const name of choices)
    await expect(list.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(list.getByRole('button')).toHaveCount(choices.length);
  await expectMenuLayout(list);
  await expect(
    menu.getByRole('button', { name: 'More', exact: true })
  ).toHaveCount(0);
  const board = await menu.locator('[data-motif="discs"]').boundingBox();
  const title = await menu
    .getByRole('heading', { name: 'Connect Four', exact: true })
    .boundingBox();
  const rows = await list.boundingBox();
  if (!board || !title || !rows)
    throw new Error('Missing game identity or action list');
  expect(board.width).toBe(56);
  expect(board.height).toBe(board.width);
  expect(Math.abs(board.x - rows.x)).toBeLessThanOrEqual(1);
  expect(board.x + board.width).toBeLessThanOrEqual(title.x);
  expect(title.x + title.width).toBeLessThanOrEqual(rows.x + rows.width + 1);
  expect(title.y).toBeLessThan(board.y + board.height);
  expect(title.y + title.height).toBeGreaterThan(board.y);
  for (const box of [board, title]) {
    expect(box.y + box.height).toBeLessThanOrEqual(rows.y);
  }
  await expectArtwork(
    list.getByRole('button', { name: 'Play with friends', exact: true }),
    'handshake'
  );
  await expectArtwork(
    list.getByRole('button', { name: 'Play against bots', exact: true }),
    'robot'
  );
  await page.screenshot({
    path: info.outputPath(`connect-four-menu-${width}.png`),
    animations: 'disabled',
  });
}

// regression: game-home-retired-menu-labels
test('storybook integration: direct Connect Four menu at 390px', async ({
  page,
}, info) => {
  await verifyMenu(page, info, 390);
});

test('storybook integration: direct Connect Four menu at 470px', async ({
  page,
}, info) => {
  await verifyMenu(page, info, 470);
});

test('storybook integration: direct Connect Four menu at 1280px', async ({
  page,
}, info) => {
  await verifyMenu(page, info, 1280);
});

async function expectChoiceInReach(choice: Locator) {
  await expect(choice).toBeFocused();
  await expect(choice).toBeInViewport({ ratio: 1 });
  const clearance = await choice.evaluate((button) => {
    const scroll = button.closest('[data-component="ScrollView"]');
    if (!scroll) throw new Error('Missing menu scroller');
    const viewport = scroll.getBoundingClientRect();
    const card = document
      .querySelector('[data-component="ReturnToGame"]')
      ?.getBoundingClientRect();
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
      below:
        Math.min(viewport.bottom, card?.top ?? viewport.bottom) -
        box.bottom -
        ring,
      reachable: button.contains(hit),
    };
  });
  expect(clearance.above).toBeGreaterThanOrEqual(0);
  expect(clearance.below).toBeGreaterThanOrEqual(0);
  expect(clearance.reachable).toBe(true);
}

async function tabToLastChoices(page: Page) {
  await page.getByTestId('game-choice-history').focus();
  for (const id of ['game-choice-how-to-play', 'game-choice-settings']) {
    await page.keyboard.press('Tab');
    await expectChoiceInReach(page.getByTestId(id));
  }
}

for (const [width, height] of [
  [320, 568],
  [568, 320],
  [667, 375],
] as const) {
  test(`storybook integration: game home keeps focus clear of Return to game at ${width}x${height}`, async ({
    page,
  }) => {
    await verifyStoryScenario(page, 'screens-game-home--game-under-way', {
      width,
      height,
      suffix: '',
      globals: { spaceViewpoint: 'host' },
    });
    const menu = page.getByTestId('game-choices');
    const scroll = menu.locator('[data-component="ScrollView"]');
    const card = page.locator('[data-component="ReturnToGame"]');
    await expect(
      card.getByRole('button', { name: 'Return to your game' })
    ).toBeVisible();
    await tabToLastChoices(page);
    expect(await scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await scroll.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const settings = page.getByTestId('game-choice-settings');
    await expectChoiceInReach(settings);
    await settings.click({ trial: true });
    await expect(card).toBeVisible();
    await page.getByTestId('toast-dismiss').click();
    await expect(card).toHaveCount(0);
    await expect
      .poll(() => scroll.evaluate((el) => el.clientHeight))
      .toBe(await menu.evaluate((el) => el.clientHeight));
    await tabToLastChoices(page);
  });
}
