import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { openHearts } from '../hearts-overhaul/evidence';

const UPRIGHT = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 664 },
  { width: 414, height: 714 },
  { width: 390, height: 844 },
];
const SIDEWAYS = [
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 740, height: 360 },
  { width: 844, height: 390 },
  { width: 915, height: 412 },
];
const PHONES = [...UPRIGHT, ...SIDEWAYS];

test('storybook integration: Hearts matched seats keep their player names during rotation and the opening play', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=screens-games-hearts-variants--matched-deal&viewMode=story'
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  for (const size of [
    { width: 320, height: 454 },
    { width: 568, height: 320 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(size);
    for (const [side, name] of [
      ['white', 'South (you)'],
      ['black', 'jordan_plays'],
      ['red', 'morgan'],
      ['blue', 'robin_42'],
    ] as const) {
      const seat = page.getByTestId(`game-session-board-seat-${side}`);
      await expect(seat).toHaveAccessibleName(name);
      const label = seat.getByText(name, { exact: true });
      await expect(label).toBeInViewport({ ratio: 1 });
      await expect
        .poll(() =>
          label.evaluate((element) => element.scrollWidth - element.clientWidth)
        )
        .toBeLessThanOrEqual(1);
    }
  }
  const card = page.getByTestId('game-session-board-card-6C');
  await card.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('game-session-board-center')).toContainText(
    'jordan_plays'
  );
});

async function openStory(page: Page, name: string): Promise<void> {
  await page.goto(
    `/iframe.html?id=screens-games-hearts-board--${name}&viewMode=story`
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

function seatPartsUnder(page: Page, mark: string): Promise<string[]> {
  return page.locator('[data-hearts-viewport]').evaluate((table, selector) => {
    const cover = table.querySelector(selector);
    if (cover === null) throw new Error(`The table has no ${selector}`);
    const over = cover.getBoundingClientRect();
    const drawn = (element: Element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      const boxes = [...table.querySelectorAll('*')]
        .filter(
          (box) =>
            box.contains(element) &&
            getComputedStyle(box).overflowX !== 'visible'
        )
        .map((box) => box.getBoundingClientRect());
      return [text.getBoundingClientRect(), ...boxes];
    };
    const meets = (boxes: readonly DOMRect[]) =>
      Math.min(over.right, ...boxes.map((box) => box.right)) -
        Math.max(over.left, ...boxes.map((box) => box.left)) >
        1 &&
      Math.min(over.bottom, ...boxes.map((box) => box.bottom)) -
        Math.max(over.top, ...boxes.map((box) => box.top)) >
        1;
    const parts = [
      ...table.querySelectorAll('section[data-position] *'),
    ].filter((part) => part !== cover && part.checkVisibility());
    const faces = parts
      .filter((part) => part.getAttribute('data-component') === 'Avatar')
      .filter((face) => meets([face.getBoundingClientRect()]))
      .map(() => 'a face');
    const words = parts
      .filter((part) => part.childElementCount === 0)
      .filter((part) => part.textContent.trim() !== '' && meets(drawn(part)))
      .map((part) => part.textContent.trim());
    return [...faces, ...words];
  }, mark);
}

async function expectNothingCovered(
  page: Page,
  story: string,
  mark: string
): Promise<void> {
  await openStory(page, story);
  for (const phone of PHONES) {
    await page.setViewportSize(phone);
    await expect
      .poll(() => seatPartsUnder(page, mark), {
        message: `${story} at ${phone.width}x${phone.height}`,
        timeout: 2000,
      })
      .toEqual([]);
  }
}

// regression: hearts-trick-counter-over-a-face
test('storybook integration: on a phone the counter of played tricks in Hearts lies on no face or name', async ({
  page,
}) => {
  const counter = '[data-trick-pile]';
  await expectNothingCovered(page, 'trick-taken', counter);
  await expectNothingCovered(page, 'without-point-marks', counter);
});

test('storybook integration: Hearts keeps the focused return action above the trick and every seat', async ({
  page,
}) => {
  await openHearts(page, 'screens-games-hearts-variants--moon-defense-review');
  const scores = page.locator('details[data-hearts-guide="scores"]');
  const back = page.locator('[data-trick-pile]');
  const jump = scores.getByRole('button', { name: 'Review trick 11' });
  if (!(await jump.isVisible())) await scores.locator('summary').press('Enter');
  await jump.press('Enter');
  await expect(scores).toBeHidden();
  for (const phone of [{ width: 320, height: 454 }, ...PHONES]) {
    await page.setViewportSize(phone);
    await expect(back).toBeFocused();
    await expect(back).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => seatPartsUnder(page, '[data-trick-pile]'))
      .toEqual([]);
    await expect
      .poll(() =>
        back.evaluate((button) => {
          const table =
            button.parentElement?.querySelector('[data-table-felt]');
          const box = button.getBoundingClientRect();
          return (
            !!table &&
            box.height >= 44 &&
            box.bottom <= table.getBoundingClientRect().top + 1
          );
        })
      )
      .toBe(true);
  }
  await back.press('Enter');
  await expect(scores.locator('summary')).toBeVisible();
  await expect(back).toBeFocused();
});
