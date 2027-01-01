import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
];

async function openHearts(page: Page, story: string): Promise<void> {
  await page.goto(
    `/iframe.html?id=screens-games-hearts-${story}&viewMode=story`
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true', {
    timeout: 15_000,
  });
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

function outOfReach(page: Page): Promise<string[]> {
  return page.locator('[data-game-board]').evaluate((room) => {
    const view = room.getBoundingClientRect();
    const parts = [
      ...room.querySelectorAll(
        '[data-testid^="game-session-board-card-"], [data-testid="game-session-board-pass"]'
      ),
    ];
    if (parts.length !== 14)
      throw new Error(`Expected 13 cards and Pass, found ${parts.length}`);
    return parts
      .filter((part) => {
        const box = part.getBoundingClientRect();
        return box.top < view.top - 1 || box.bottom > view.bottom + 1;
      })
      .map((part) => part.getAttribute('data-testid') ?? '');
  });
}

test('storybook integration: every Hearts card and Pass stay in reach when the phone is turned while passing', async ({
  page,
}) => {
  for (const phone of PHONES) {
    const turned = { width: phone.height, height: phone.width };
    await page.setViewportSize(phone);
    await openHearts(page, 'board--passing');
    await page.setViewportSize(turned);
    await expect
      .poll(() => outOfReach(page), {
        message: `turned from ${phone.width}x${phone.height}`,
        timeout: 3000,
      })
      .toEqual([]);
  }
});

async function expectTouchTarget(button: Locator) {
  await expect(button).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => (await button.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(44);
}

for (const [choice, scores, start, turned] of [
  [
    'sub',
    'avery -52, jordan_plays 0, morgan 0, robin_42 0',
    [320, 454],
    [568, 320],
  ],
  [
    'add',
    'avery 0, jordan_plays 52, morgan 52, robin_42 52',
    [640, 360],
    [360, 640],
  ],
] as const) {
  test(`storybook integration: Hearts keeps both scoring choices in reach after turning to ${choice === 'add' ? 'add to opponents' : 'subtract from your score'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: start[0], height: start[1] });
    await openHearts(page, 'variants--guaranteed-claim');
    const claim = page.getByRole('button', { name: 'Claim 2 tricks' });
    await expectTouchTarget(claim);
    await claim.press('Enter');
    const prompt = page.getByTestId('game-session-board-moon-choice');
    await expect(prompt).toHaveAccessibleName('You shot the sun!');
    for (const [width, height] of [
      start,
      turned,
      [844, 390],
      [768, 512],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expectTouchTarget(
        prompt.getByRole('button', { name: 'Add 52 to each opponent' })
      );
      await expectTouchTarget(
        prompt.getByRole('button', { name: 'Subtract 52 from my score' })
      );
    }
    await page.getByTestId(`game-session-board-moon-${choice}`).click();
    await expect(prompt).toBeHidden();
    await expect(page.locator('[data-stage-status]')).toContainText(scores);
  });
}

async function openShortHearts(page: Page, story: string) {
  await page.addInitScript(() => {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        document.documentElement.style.fontSize = '200%';
      },
      { once: true }
    );
  });
  await page.setViewportSize({ width: 320, height: 454 });
  await openHearts(page, story);
}

function cardsOutsidePlayArea(hand: Element[]) {
  return hand
    .filter((card) => {
      const { width, height, top, left, right, bottom } =
        card.getBoundingClientRect();
      return (
        width < 44 ||
        height < 44 ||
        top < 0 ||
        left < 0 ||
        bottom > innerHeight ||
        right > innerWidth
      );
    })
    .map((card) => card.getAttribute('aria-label'));
}

async function expectPlayableHand(cards: Locator, count: number) {
  await expect(cards).toHaveCount(count);
  await expect.poll(() => cards.evaluateAll(cardsOutsidePlayArea)).toEqual([]);
}

test('storybook integration: turning a Hearts deal at 200% text keeps every card and the chosen pass in reach', async ({
  page,
}) => {
  await openShortHearts(page, 'interaction--pass-and-play');
  const cards = page.getByTestId(/^game-session-board-card-/);
  await expectPlayableHand(cards, 13);
  await cards.first().click();
  await page.setViewportSize({ width: 568, height: 320 });
  await expectPlayableHand(cards, 13);
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
  await cards.nth(1).click();
  await cards.nth(2).click();
  await expectPlayableHand(cards, 13);
  const pass = page.getByTestId('game-session-board-pass');
  await expectTouchTarget(pass);
  await expect(pass).toBeEnabled();
  await pass.click();
  const board = page.getByTestId('game-session-board');
  await expect(board).toHaveAttribute('data-position', /:play:/);
  for (const key of ['Enter', 'Space', 'Enter', 'Space']) {
    await expectPlayableHand(cards, 13);
    const before = await board.getAttribute('data-position');
    if (!before) throw new Error('Missing trick position');
    const legal = page
      .getByRole('toolbar', { name: 'Your hand' })
      .locator('button[aria-disabled="false"]')
      .first();
    await legal.press(key);
    await expect(board).not.toHaveAttribute('data-position', before);
  }
  await expectPlayableHand(cards, 12);
});

test('storybook integration: a player can reach both legal spades in Hearts at 200% text after turning the phone', async ({
  page,
}) => {
  await openShortHearts(page, 'board--your-turn-to-play');
  const cards = page.getByTestId(/^game-session-board-card-/);
  await expectPlayableHand(cards, 9);
  await page.setViewportSize({ width: 568, height: 320 });
  await expectPlayableHand(cards, 9);
  const two = page.getByTestId('game-session-board-card-2S');
  const eight = page.getByTestId('game-session-board-card-8S');
  await expect(two).toBeEnabled();
  await two.press('ArrowRight');
  await expect(eight).toBeFocused();
  await expect(eight).toBeEnabled();
  await expectTouchTarget(eight);
});
