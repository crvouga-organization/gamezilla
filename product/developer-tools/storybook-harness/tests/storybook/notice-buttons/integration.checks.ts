import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const SCREENS = [
  'screens-privacy--access-needs-proof',
  'screens-spaces-share--search-denied',
  'screens-search-people-denied--signed-out',
  'screens-friends-list--failed-with-cached-friends',
] as const;

function besideTheWords(notices: readonly Element[]) {
  return notices.flatMap((notice) => {
    const button = notice.querySelector('button');
    const words = button?.parentElement?.previousElementSibling;
    if (!button || !words) return [];
    const [own, text] = [button, words].map((element) => {
      const { bottom, height, left, top } = element.getBoundingClientRect();
      return { bottom, left, middle: top + height / 2, top };
    });
    if (!own || !text) return [];
    return [
      {
        below: own.top >= text.bottom,
        indent: Math.round(Math.abs(own.left - text.left)),
        offTheMiddle: Math.round(Math.abs(own.middle - text.middle)),
      },
    ];
  });
}

async function noticeButton(page: Page, story: string) {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  const notices = page.locator('[data-component="ActionNotice"]:visible');
  const [button] = await notices.evaluateAll(besideTheWords);
  if (!button) throw new Error(`No notice with a button in ${story}`);
  return button;
}

// regression: notice-button-stands-above-the-middle
test('storybook integration: the button of a notice stands in the middle of its row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const story of SCREENS) {
    const button = await noticeButton(page, story);
    expect(button.below, story).toBe(false);
    expect(button.offTheMiddle, story).toBeLessThan(2);
  }
});

test('storybook integration: on a phone the button of a notice starts below its words', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const story of SCREENS) {
    const button = await noticeButton(page, story);
    expect(button.below, story).toBe(true);
    expect(button.indent, story).toBeLessThan(2);
  }
});
