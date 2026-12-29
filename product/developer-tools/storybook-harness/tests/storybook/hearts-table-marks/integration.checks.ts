import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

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

// regression: hearts-trick-tag-over-the-score
test('storybook integration: on a phone the tag of a taken trick in Hearts lies on no score, name or face', async ({
  page,
}) => {
  const tag = '[data-seat-facts] + span';
  await expectNothingCovered(page, 'trick-taken', tag);
  await expectNothingCovered(page, 'queen-taken', tag);
  await expectNothingCovered(page, 'complete-trick', tag);
});

// regression: hearts-trick-counter-over-a-face
test('storybook integration: on a phone the counter of played tricks in Hearts lies on no face or name', async ({
  page,
}) => {
  const counter = '[data-trick-pile]';
  await expectNothingCovered(page, 'trick-taken', counter);
  await expectNothingCovered(page, 'without-point-marks', counter);
});
