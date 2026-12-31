import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const ONE_LINE = 'Your move.';
const FULL =
  'That move would leave your pawn on h5 hanging: it can be captured without a recapture, and the knight behind it falls next.';

async function openCompanionWords(
  page: Page,
  story: string,
  width: number,
  height = 900
): Promise<Locator> {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  return page
    .locator('[data-component="SpeechBubble"]')
    .first()
    .locator('p[role="status"]');
}

function firstLine(words: Locator, text: string) {
  return words.evaluate((element, next) => {
    element.textContent = next;
    const container = element.closest('[data-component="SpeechBubble"]');
    if (container === null) return null;
    return {
      top:
        element.getBoundingClientRect().top -
        container.getBoundingClientRect().top,
      lines: Math.round(
        element.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(element).lineHeight)
      ),
    };
  }, text);
}

for (const [width, height] of [
  [390, 700],
  [1280, 900],
] as const) {
  test(`storybook integration: the companion's first line stays put as its message gains lines at ${width}`, async ({
    page,
  }) => {
    const words = await openCompanionWords(
      page,
      'screens-games-chess-companion--quiet',
      width,
      height
    );
    const short = await firstLine(words, ONE_LINE);
    const long = await firstLine(words, FULL);
    expect(short?.lines).toBe(1);
    expect(long?.lines).toBeGreaterThan(1);
    expect(long?.top).toBe(short?.top);
  });
}

async function expectWordsHeldBesideAMove(
  page: Page,
  width: number
): Promise<void> {
  const quiet = await firstLine(
    await openCompanionWords(
      page,
      'screens-games-chess-companion--quiet',
      width
    ),
    ONE_LINE
  );
  const graded = await firstLine(
    await openCompanionWords(
      page,
      'screens-games-chess-companion--praise',
      width
    ),
    ONE_LINE
  );
  await expect(
    page.locator('[data-component="CompanionLine"]').getByText(/ · /).first()
  ).toBeVisible();
  expect(graded?.top).toBe(quiet?.top);
}

// regression: companion-words-jump-when-it-names-a-move
test("storybook integration: the companion's first line stays put when it starts naming a move at 390", async ({
  page,
}) => {
  await expectWordsHeldBesideAMove(page, 390);
});

test("storybook integration: the companion's first line stays put when it starts naming a move at 1280", async ({
  page,
}) => {
  await expectWordsHeldBesideAMove(page, 1280);
});
