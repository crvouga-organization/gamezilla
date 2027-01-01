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
  await expect(root).toHaveAttribute('data-story-ready', 'true');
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
