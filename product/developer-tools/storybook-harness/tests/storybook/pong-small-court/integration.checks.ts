import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

type Size = { readonly width: number; readonly height: number };

const SMALL_COURTS: readonly Size[] = [
  { width: 320, height: 454 },
  { width: 375, height: 553 },
  { width: 390, height: 480 },
  { width: 667, height: 331 },
];
const PHONES: readonly Size[] = [
  { width: 320, height: 454 },
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 664 },
];

async function openStory(
  page: Page,
  name: string,
  viewport: Size = { width: 390, height: 844 }
): Promise<void> {
  await page.setViewportSize(viewport);
  await page.goto(
    `/iframe.html?id=screens-games-pong-stage--${name}&viewMode=story`
  );
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true');
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

test('storybook integration: a compact Pong court fits both players and the score before and after resizing', async ({
  page,
}) => {
  const phone = { width: 320, height: 568 };
  await openStory(page, 'shared-paddle-movement', phone);
  const court = page.getByTestId('game-session-board');
  const score = page.getByTestId('game-session-board-scoreline');
  const players = page.locator('[data-component="GamePlayerChip"]:visible');
  const guidance = page.locator('[data-turn-pill-line="title"] > span').first();
  for (const viewport of [
    phone,
    { width: 320, height: 454 },
    { width: 390, height: 844 },
    phone,
  ]) {
    await page.setViewportSize(viewport);
    await expect(players).toHaveCount(2);
    await expect(guidance).toBeInViewport({ ratio: 1 });
    for (const player of await players.all())
      await expect(player).toBeInViewport({ ratio: 1 });
    await expect(score).toHaveText(/0\s*–\s*0/);
    await expect(score).toBeInViewport({ ratio: 1 });
    await expect(court).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-game-board-content]')).toHaveCSS(
      'zoom',
      '1'
    );
    const box = await court.boundingBox();
    if (!box) throw new Error('Missing Pong court');
    if (viewport.height >= phone.height)
      expect(box.width).toBeCloseTo(viewport.width, 0);
    const banner = await page
      .getByTestId('game-session-board-status')
      .boundingBox();
    if (!banner) throw new Error('Missing countdown');
    for (const side of ['first', 'second']) {
      const cue = page.getByTestId(`game-session-board-${side}-gesture`);
      await expect(cue).toBeInViewport({ ratio: 1 });
      const hint = await cue.boundingBox();
      if (!hint) throw new Error('Missing paddle hint');
      expect(hint.y).toBeGreaterThanOrEqual(banner.y + banner.height);
      expect(hint.y + hint.height).toBeLessThanOrEqual(box.y + box.height);
    }
  }
  for (const [side, key] of [
    ['first', 's'],
    ['second', 'ArrowDown'],
  ] as const) {
    const paddle = page.getByTestId(`game-session-board-${side}-paddle`);
    const before = Number(await paddle.getAttribute('y'));
    await page.keyboard.press(key);
    await expect(court).toBeFocused();
    expect(Number(await paddle.getAttribute('y'))).toBeGreaterThan(before);
  }
});

function statisticsOutsideCourt(page: Page): Promise<number> {
  return page.locator('[data-stage="finished"]').evaluate((status) => {
    const words = document.createRange();
    words.selectNodeContents(status);
    const drawn = words.getBoundingClientRect();
    const court = status.parentElement?.getBoundingClientRect();
    const above = (court?.top ?? 0) - drawn.top;
    const below = drawn.bottom - (court?.bottom ?? 0);
    return Math.round(Math.max(0, above) + Math.max(0, below));
  });
}

function detailCutInStrip(page: Page): Promise<number> {
  return page
    .getByTestId('game-session-board-activity')
    .locator('strong')
    .evaluate((detail) =>
      Math.max(
        ...[detail, ...detail.querySelectorAll('*')].map(
          (part) => part.scrollWidth - part.clientWidth
        )
      )
    );
}

test('storybook integration: a small Pong court keeps the practice action centered and full size after a drill', async ({
  page,
}) => {
  await openStory(page, 'finished');
  const practice = page.getByTestId('result-practice');
  await expect(practice).toBeFocused();
  await expect(page.getByTestId('game-session-board-scoreline')).toHaveCount(0);
  for (const size of [...SMALL_COURTS, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    await expect(practice).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        practice.evaluate((button) => button.getBoundingClientRect().height)
      )
      .toBeGreaterThanOrEqual(44);
    const court = await page.getByTestId('game-session-board').boundingBox();
    const button = await practice.boundingBox();
    if (!court || !button) throw new Error('Expected a court and a drill');
    expect(button.y).toBeGreaterThan(court.y + court.height);
    expect(button.x + button.width / 2).toBeCloseTo(
      court.x + court.width / 2,
      0
    );
  }
});

// regression: pong-final-statistics-cut-on-small-courts
test('storybook integration: every line of the final statistics stays on a small Pong court', async ({
  page,
}) => {
  await openStory(page, 'finished');
  const status = page.locator('[data-stage="finished"]');
  await expect(status).toContainText('Final score');
  await expect(status).toContainText('Recover toward center');
  for (const size of SMALL_COURTS) {
    await page.setViewportSize(size);
    await expect
      .poll(() => statisticsOutsideCourt(page), {
        message: `statistics outside the court at ${size.width}x${size.height}`,
      })
      .toBe(0);
  }
});

// regression: pong-activity-strip-cut-beside-empty-half
test('storybook integration: the strip above a Pong court shows its numbers whole on a phone', async ({
  page,
}) => {
  await openStory(page, 'arcade-recap');
  const strip = page.getByTestId('game-session-board-activity');
  await expect(strip).toContainText('Peak');
  for (const size of PHONES) {
    await page.setViewportSize(size);
    await expect
      .poll(() => detailCutInStrip(page), {
        message: `numbers cut in the strip at ${size.width}x${size.height}`,
      })
      .toBeLessThanOrEqual(1);
  }
});

test('storybook integration: private Pong practice takes the first arrow on opening and after Try again', async ({
  page,
}) => {
  await openStory(page, 'retry-last-missed-return', {
    width: 1024,
    height: 650,
  });
  const retry = page.getByTestId('pong-retry-open');
  await expect(retry).toBeFocused();
  const result = page.getByTestId('game-session-board-status');
  await expect(result).toContainText('Final score 0–1');
  const original = await result.innerText();
  await page.keyboard.press('Enter');
  const court = page.getByTestId('pong-retry');
  const reset = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(court).toBeFocused();
  await expect(reset).toBeDisabled();
  await page.keyboard.press('ArrowDown');
  await expect(reset).toBeEnabled();
  await reset.press('Enter');
  await expect(court).toBeFocused();
  await expect(reset).toBeDisabled();
  await page.keyboard.press('ArrowUp');
  await expect(reset).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(retry).toBeFocused();
  await expect(result).toHaveText(original, { useInnerText: true });
});

test('storybook integration: private Pong practice fits the court, cue and both actions on a sideways phone at 200% text', async ({
  page,
}) => {
  await page.addInitScript(() => {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        document.documentElement.style.fontSize = '200%';
      },
      { once: true }
    );
  });
  await openStory(page, 'retry-last-missed-return', {
    width: 568,
    height: 320,
  });
  await page.getByTestId('pong-retry-open').press('Enter');
  const court = page.getByTestId('pong-retry');
  const cue = page.getByTestId('pong-retry-feedback');
  const reset = page.getByRole('button', { name: 'Try again', exact: true });
  const back = page.getByRole('button', { name: 'Back to results' });
  for (const screen of [
    { width: 568, height: 320 },
    { width: 667, height: 331 },
    { width: 812, height: 375 },
  ]) {
    await page.setViewportSize(screen);
    for (const part of [court, cue, reset, back]) {
      await expect(part).toBeInViewport({ ratio: 0.99 });
    }
    await expect(court).toBeFocused();
    const position = await back.boundingBox();
    await page.keyboard.press('ArrowUp');
    await expect(reset).toBeEnabled();
    expect(await back.boundingBox()).toEqual(position);
    await reset.press('Enter');
    await expect(reset).toBeDisabled();
  }
  await back.click();
  await expect(page.getByTestId('pong-retry-open')).toBeFocused();
});
