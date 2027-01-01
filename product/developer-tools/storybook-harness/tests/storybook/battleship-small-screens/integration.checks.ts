import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const SHORT = [
  { width: 320, height: 454 },
  { width: 320, height: 480 },
  { width: 360, height: 480 },
];
const UPRIGHT = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 664 },
  { width: 414, height: 714 },
];
const SIDEWAYS = [
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];

const RUNNING = 'screens-games-battleship-board--vs-bot';
const RECORDED = 'screens-games-battleship-review--recorded-game';

async function openStory(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  const root = page.locator('#storybook-root');
  await expect(root).toHaveAttribute('data-story-ready', 'true', {
    timeout: 15_000,
  });
  await expect(root).not.toHaveAttribute('data-story-status', 'error');
}

test('storybook integration: Battleship keeps the failed fleet save and its retry together after rotation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await openStory(page, 'screens-games-battleship-setup--fleet-save-failed');
  const retry = page.getByRole('button', { name: 'Retry save' });
  const alert = page.getByRole('alert');
  const ready = page.getByTestId('game-session-setup-choose');
  for (const size of [
    { width: 320, height: 454 },
    { width: 568, height: 320 },
  ]) {
    await page.setViewportSize(size);
    await expect(retry).toBeFocused();
    await expect(retry).toBeInViewport({ ratio: 1 });
    await expect(alert).toBeInViewport({ ratio: 1 });
    await expect(retry).toHaveAccessibleDescription(/on this device/);
    await expect(ready).toBeEnabled();
    await expect(ready).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Saved', exact: true })
  ).toBeDisabled();
  await expect(alert).toHaveCount(0);
  await ready.click();
  await expect(page.getByTestId('game-session-setup-locked')).toBeVisible();
});

function coveredParts(page: Page, parts: string): Promise<string[]> {
  return page.locator(parts).evaluateAll((elements) =>
    elements
      .filter((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const top = document.elementFromPoint(x + width / 2, y + height / 2);
        return !element.contains(top);
      })
      .map(
        (element) =>
          element.getAttribute('aria-label') ?? element.textContent.trim()
      )
  );
}

function seaPastItsRoom(page: Page): Promise<number> {
  return page
    .locator('[data-board-theme="battleship"]:visible')
    .first()
    .evaluate((sea) => {
      const room = sea.closest('[data-game-board]');
      if (room === null) throw new Error('The sea lies outside the stage');
      const { right } = room.getBoundingClientRect();
      return Math.round(sea.getBoundingClientRect().right - right);
    });
}

// regression: battleship-bot-covers-the-players-on-short-phones
test('storybook integration: in Battleship against the computer a short phone shows both players and all ten columns', async ({
  page,
}) => {
  for (const size of SHORT) {
    const phone = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await openStory(page, RUNNING);
    await expect(page.locator('[data-chip-frame]')).toHaveCount(2);
    expect(await coveredParts(page, '[data-chip-frame]'), phone).toEqual([]);
    expect(await seaPastItsRoom(page), phone).toBeLessThanOrEqual(0);
  }
});

// regression: battleship-replay-squashed
test('storybook integration: the squares of a recorded Battleship game are square on every phone', async ({
  page,
}) => {
  for (const size of [...SHORT, ...UPRIGHT, ...SIDEWAYS]) {
    await page.setViewportSize(size);
    await openStory(page, RECORDED);
    const square = await page
      .locator('[data-board-theme="battleship"]:visible [data-cell]')
      .first()
      .evaluate((cell) => {
        const { width, height } = cell.getBoundingClientRect();
        return width / height;
      });
    expect(square, `${size.width}x${size.height}`).toBeCloseTo(1, 1);
  }
});

// regression: battleship-replay-buttons-out-of-reach
test('storybook integration: a recorded Battleship game shows its players, the whole sea and every button on every phone', async ({
  page,
}) => {
  for (const size of [...SHORT, ...UPRIGHT, ...SIDEWAYS]) {
    const phone = `${size.width}x${size.height}`;
    await page.setViewportSize(size);
    await openStory(page, RECORDED);
    await expect(
      page.getByRole('button', { name: 'Review shots' })
    ).toBeInViewport({ ratio: 0.9 });
    await expect(page.getByRole('button', { name: 'Next' })).toBeInViewport({
      ratio: 0.9,
    });
    expect(
      await coveredParts(
        page,
        '[data-chip-frame], [data-screen-intro-actions] button, [data-game-slot="controls"] button:visible'
      ),
      phone
    ).toEqual([]);
    expect(await seaPastItsRoom(page), phone).toBeLessThanOrEqual(0);
  }
});

function clippedShotLabels(items: Element[]) {
  return items
    .filter((button) => {
      const box = button.getBoundingClientRect();
      const text = button.querySelector('p')?.getBoundingClientRect();
      return (
        box.width < 44 ||
        box.height < 44 ||
        !text ||
        text.left < box.left - 0.5 ||
        text.right > box.right + 0.5 ||
        text.top < box.top - 0.5 ||
        text.bottom > box.bottom + 0.5
      );
    })
    .map((button) => button.textContent);
}

test('storybook integration: a finished Battleship game keeps every shot label inside its button at 200% text', async ({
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
  await page.setViewportSize({ width: 320, height: 454 });
  await openStory(page, 'screens-games-battleship-board--won-against-a-bot');
  const actions = page.locator(
    '[data-sizing="content"]:has(> [data-action="analyze-shot"])'
  );
  const buttons = actions.getByRole('button');
  for (const size of [
    { width: 320, height: 454 },
    { width: 568, height: 320 },
  ]) {
    await page.setViewportSize(size);
    await expect(buttons).toHaveText([
      'First shot',
      'Previous shot',
      'Next shot',
      'Final position',
      'Next sinking',
      'Analyze shot',
      'Review shots',
    ]);
    await expect.poll(() => buttons.evaluateAll(clippedShotLabels)).toEqual([]);
    const analyze = actions.getByRole('button', { name: 'Analyze shot' });
    await analyze.press('Enter');
    const hide = actions.getByRole('button', { name: 'Hide analysis' });
    await expect(hide).toBeInViewport({ ratio: 0.99 });
    await hide.press('Enter');
    await expect(analyze).toBeInViewport({ ratio: 0.99 });
  }
});

test('storybook integration: the last shot leaves a usable review button focused', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await openStory(page, 'screens-games-battleship-board--won-against-a-bot');
  const action = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await action('First shot').press('Enter');
  await expect(action('Next shot')).toBeFocused();
  await expect(action('Next shot')).toBeInViewport({ ratio: 0.99 });
  await action('Final position').press('Enter');
  await expect(action('Previous shot')).toBeFocused();
  await expect(action('Previous shot')).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press('Enter');
  await action('Next sinking').press('Enter');
  await expect(action('Analyze shot')).toBeFocused();
  await expect(action('Analyze shot')).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press('Enter');
  await expect(action('Hide analysis')).toBeFocused();
  await expect(page.getByText(/G10 · Relative density/)).toBeVisible();
});
