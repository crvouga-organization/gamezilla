import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { trackBrowserConsole } from '../../storybook/browser-console-tracker';
import { expect, test } from '../../storybook/browser-test';
import { trackBrowserLayout } from '../../storybook/layout-stability-tracker';
import { captureFontSchedule } from './font-capture';

const cases = [
  ['board--recall-and-restore', 1440],
  ['board--recover-and-submit', 1440],
  ['puzzle--enlarged-blank', 1440],
  ['board--accepted-exchange', 390],
  ['board--accepted-pass', 390],
] as const;

// regression: storybook-word-tiles-font-focus-scroll-race
for (const [story, width] of cases) {
  test(`storybook integration: font readiness ${story} dark ${width}x844`, async ({
    context,
  }, info) => {
    const results = [];
    for (const held of [false, true]) {
      results.push(
        await captureFontSchedule(
          await context.newPage(),
          { story, held, width },
          info
        )
      );
    }
    const [ready, held] = results;
    if (!ready || !held) throw new Error('Both font schedules are required');
    const pair = JSON.stringify(
      results.map(({ state, reached, pending }) => ({
        state,
        reached,
        pending,
      })),
      null,
      2
    );
    await writeFile(info.outputPath('viewport-pair.json'), pair);
    await info.attach('viewport-pair', {
      body: pair,
      contentType: 'application/json',
    });
    expect.soft(held.state).toEqual(ready.state);
    const name = [
      ...'product/developer-tools/storybook-harness'.split('/'),
      '.cache',
      'font-readiness',
      `${story}-dark-${width}.png`,
    ];
    await mkdir(dirname(info.snapshotPath(...name)), { recursive: true });
    await writeFile(info.snapshotPath(...name), ready.png);
    expect.soft(held.png).toMatchSnapshot(name);
    expect.soft(held.pending).toEqual({ ready: false, focusCount: 0 });
    expect(held.reached).toBe('font-load');
  });
}

// regression: storybook-word-tiles-font-focus-scroll-race
test('storybook integration: font readiness failure stays a native loader failure', async ({
  playwright,
  launchOptions,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Missing Storybook base URL');
  const browser = await playwright.chromium.launch(launchOptions);
  try {
    const consoleLog = trackBrowserConsole(browser).begin();
    const layout = trackBrowserLayout(browser).begin();
    const page = await browser.newPage({ baseURL });
    const story = 'screens-games-word-tiles-puzzle--enlarged-blank';
    const url = new URL(`/iframe.html?id=${story}&viewMode=story`, baseURL)
      .href;
    let blocked = 0;
    await page.route(/\.woff2?(?:\?|$)/, (route) => {
      blocked += 1;
      return route.abort('failed');
    });
    await page.goto(url);
    await expect(page.locator('.sb-errordisplay')).toBeVisible();
    expect(
      await page.locator('#storybook-root').getAttribute('data-story-ready')
    ).not.toBe('true');
    await layout.settle();
    expect(layout.measured()).toBeGreaterThan(0);
    expect(layout.problems()).toEqual([]);
    expect(blocked).toBeGreaterThan(0);
    const error = (message: string) => ({ kind: 'error', url, message });
    expect(consoleLog.entries()).toEqual(
      expect.arrayContaining([
        error(`Error rendering story '${story}':`),
        error('NetworkError: A network error occurred.'),
      ])
    );
    expect(
      consoleLog
        .entries()
        .filter(
          (entry) =>
            entry.message === 'Failed to load resource: net::ERR_FAILED'
        )
    ).toEqual(
      Array.from({ length: blocked }, () =>
        error('Failed to load resource: net::ERR_FAILED')
      )
    );
    expect(consoleLog.entries()).toHaveLength(blocked + 2);
  } finally {
    await browser.close();
  }
});
