import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

async function checkRoster(page: Page, story: string, group = 'setup') {
  await page.goto(
    `/iframe.html?id=screens-game-sessions-${group}--${story}&viewMode=story`
  );
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
  for (const id of ['game-session-mode', 'game-session-setup-seats']) {
    await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
  }
}

async function expectSideLabels(page: Page) {
  const seats = page.getByTestId('game-session-setup-seats');
  for (const side of ['Red circle', 'Yellow diamond']) {
    const label = seats.getByText(side, { exact: true });
    await expect(label).toBeInViewport({ ratio: 1 });
    const shape = await label.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return {
        clipped: element.scrollWidth > element.clientWidth,
        lines: range.getClientRects().length,
      };
    });
    expect(shape.clipped).toBe(false);
    expect(shape.lines).toBeLessThanOrEqual(2);
  }
}

test('both side names and the host invitation fit a timed lobby at 320×454', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await checkRoster(page, 'invite-to-timed-game', 'setup-details');
  await expectSideLabels(page);
  const invite = page.getByTestId('game-session-share-table');
  const ready = page.getByTestId('game-session-ready');
  await expect(invite).toBeInViewport({ ratio: 1 });
  await expect(ready).toBeInViewport({ ratio: 1 });
  expect((await invite.boundingBox())?.y).toBe((await ready.boundingBox())?.y);
});

for (const size of [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
]) {
  test(`hosts can change sides without scrolling at ${size.width}×${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const ready = page.getByTestId('game-session-ready');
    await checkRoster(page, 'waiting-for-players');
    await expect(ready).toBeInViewport({ ratio: 1 });
    const before = await ready.boundingBox();
    await expect(page.getByTestId('game-session-swap')).toBeInViewport({
      ratio: 1,
    });
    await checkRoster(page, 'start-and-play');
    await expect(page.getByTestId('game-session-start')).toBeInViewport({
      ratio: 1,
    });
    await expect(page.getByTestId('game-session-swap')).toBeInViewport({
      ratio: 1,
    });
    expect(await ready.boundingBox()).toEqual(before);
  });
}

test('both clock inputs fit above the host controls on a 390px phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await checkRoster(page, 'timed-setup');
  for (const field of ['minutes', 'increment', 'start', 'ready']) {
    await expect(page.getByTestId(`game-session-${field}`)).toBeInViewport({
      ratio: 1,
    });
  }
});

test('start and readiness keep one row of controls as a short phone gets taller', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await checkRoster(page, 'invitation-pending');
  const ready = page.getByTestId('game-session-ready');
  await expect(ready).toBeInViewport({ ratio: 1 });
  const compact = await ready.boundingBox();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByTestId('game-session-startable')).toBeInViewport({
    ratio: 1,
  });
  const startButton = page.getByTestId('game-session-start');
  await expect(startButton).toBeInViewport({ ratio: 1 });
  const start = await startButton.boundingBox();
  const current = await ready.boundingBox();
  expect(current?.height).toBe(compact?.height);
  expect(current?.y).toBe(start?.y);
});

for (const size of [
  { width: 320, height: 454 },
  { width: 844, height: 390 },
]) {
  test(`storybook integration: both players see the invitation and both seats at ${size.width}×${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await checkRoster(page, 'invited-to-play');
    await expectSideLabels(page);
    for (const word of ['invitation', 'accept', 'decline']) {
      await expect(
        page.getByTestId(`game-session-black-${word}`)
      ).toBeInViewport({ ratio: 1 });
    }
    await checkRoster(page, 'invitation-pending');
    await expectSideLabels(page);
    await expect(page.getByTestId('game-session-startable')).toHaveText(
      'Waiting for the invited player to accept.'
    );
    await expect(page.getByTestId('game-session-start')).toBeDisabled();
    for (const word of ['startable', 'start', 'ready']) {
      await expect(page.getByTestId(`game-session-${word}`)).toBeInViewport({
        ratio: 1,
      });
    }
  });
}
