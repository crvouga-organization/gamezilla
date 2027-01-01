import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

type Shown = { readonly text: string; readonly cut: number };

const UPRIGHT = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 664 },
  { width: 414, height: 714 },
];
const PHONES = [...UPRIGHT, { width: 844, height: 390 }];
const SHORT = [
  { width: 320, height: 454 },
  { width: 390, height: 480 },
];

function openStory(page: Page, name: string): Promise<void> {
  return openStoryById(page, `screens-games-word-tiles-board-states--${name}`);
}

async function openStoryById(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

function shownInCards(page: Page, part: string): Promise<Shown[]> {
  return page
    .locator(`[data-component="GamePlayerChip"] [data-has-facts] ${part}`)
    .evaluateAll((elements) =>
      elements.map((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        const drawn = text.getBoundingClientRect();
        const own = element.getBoundingClientRect();
        const row = element
          .closest('[data-has-facts]')
          ?.getBoundingClientRect();
        const rowEnd = row?.right ?? 0;
        const end = Math.min(own.right, rowEnd);
        return {
          text: element.textContent.trim(),
          cut: Math.max(
            0,
            Math.round(drawn.right - end),
            Math.round(own.right - rowEnd)
          ),
        };
      })
    );
}

function wordsCutInCards(page: Page): Promise<string[]> {
  return page
    .locator(
      '[data-component="GamePlayerChip"] [data-component="GameSeatStat"] > :first-child'
    )
    .evaluateAll((words) =>
      words
        .filter((word) => getComputedStyle(word).opacity !== '0')
        .filter((word) => word.scrollWidth > word.clientWidth + 1)
        .map((word) => word.textContent)
    );
}

// regression: player-card-score-cut-off-beside-a-clock
test('storybook integration: a player card keeps every digit of a score beside a clock on a phone', async ({
  page,
}) => {
  for (const phone of PHONES) {
    await page.setViewportSize(phone);
    await openStory(page, 'late-in-a-timed-game');
    const scores = '[data-component="GameSeatStat"] > :last-child';
    expect(
      await shownInCards(page, scores),
      `${phone.width}x${phone.height}`
    ).toEqual([
      { text: '245', cut: 0 },
      { text: '238', cut: 0 },
    ]);
    await expect.poll(() => wordsCutInCards(page)).toEqual([]);
  }
});

// regression: player-card-tile-count-cut-off
test('storybook integration: a player card says in full how many tiles the other player holds on a phone', async ({
  page,
}) => {
  const visits = [
    ...PHONES.map((phone) => ({ phone, story: 'late-in-the-game' })),
    ...[...UPRIGHT, ...SHORT].map((phone) => ({
      phone,
      story: 'late-in-a-timed-game',
    })),
    ...SHORT.map((phone) => ({ phone, story: 'late-against-a-bot' })),
  ];
  for (const { phone, story } of visits) {
    await page.setViewportSize(phone);
    await openStory(page, story);
    expect(
      await shownInCards(page, '[data-component="Badge"]'),
      `${story} at ${phone.width}x${phone.height}`
    ).toEqual([{ text: '7 tiles', cut: 0 }]);
  }
});

type Part = {
  readonly text: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

const EMPTY_LINE_SPACE = 4;

function partsOfCards(page: Page): Promise<Part[][]> {
  return page.locator('[data-chip-frame]').evaluateAll((cards) =>
    cards.map((card) => {
      const line = card.querySelector('[data-chip-name]')?.parentElement;
      return [
        ...(line?.children ?? []),
        ...(line?.nextElementSibling?.children ?? []),
      ]
        .map((part) => ({ part, box: part.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 2 && box.height > 2)
        .map(({ part, box }) => ({
          text: part.textContent,
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
        }));
    })
  );
}

function overlaps(one: Part, two: Part): boolean {
  const across = Math.min(one.right, two.right) - Math.max(one.left, two.left);
  const down = Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top);
  return across > 1 && down > EMPTY_LINE_SPACE;
}

async function partsDrawnOverEachOther(page: Page): Promise<string[]> {
  const cards = await partsOfCards(page);
  expect(cards.flat().length).toBeGreaterThan(cards.length);
  return cards.flatMap((parts) =>
    parts.flatMap((one, index) =>
      parts
        .slice(index + 1)
        .filter((two) => overlaps(one, two))
        .map((two) => `${one.text} / ${two.text}`)
    )
  );
}

for (const story of [
  'screens-games-quoridor-classic--opening',
  'screens-games-quoridor-four--opening',
  'screens-games-battleship-board--opening',
]) {
  test(`storybook integration: a player card keeps its name, its mark and its figure apart on ${story}`, async ({
    page,
  }) => {
    for (const phone of [...PHONES, ...SHORT]) {
      await page.setViewportSize(phone);
      await openStoryById(page, story);
      await expect(page.locator('[data-chip-frame]').first()).toBeVisible();
      expect(
        await partsDrawnOverEachOther(page),
        `${phone.width}x${phone.height}`
      ).toEqual([]);
    }
  });
}
