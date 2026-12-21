import type { Browser, Page, PlaywrightWorkerOptions } from '@playwright/test';
import {
  type BrowserConsoleTracker,
  trackBrowserConsole,
} from '../../../storybook/browser-console-tracker';
import { expect, test } from '../../../storybook/browser-test';

type Control = {
  readonly page: Page;
  readonly tracker: BrowserConsoleTracker;
};

async function withControl(
  playwright: { chromium: { launch: (options: object) => Promise<Browser> } },
  launchOptions: PlaywrightWorkerOptions['launchOptions'],
  run: (control: Control) => Promise<void>
): Promise<void> {
  const browser = await playwright.chromium.launch(launchOptions);
  try {
    const tracker = trackBrowserConsole(browser).begin();
    const page = await browser.newPage();
    await page.route('http://console.test/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><main><p>Clean</p></main>',
      })
    );
    await page.goto('http://console.test/');
    await run({ page, tracker });
  } finally {
    await browser.close();
  }
}

test('storybook integration: browser console accepts a clean page', async ({
  playwright,
  launchOptions,
}) => {
  await withControl(playwright, launchOptions, async ({ page, tracker }) => {
    await page.evaluate("console.info('informational')");
    expect(tracker.problems()).toEqual([]);
  });
});

const EMIT_CONSOLE_PROBLEMS = `
  console.warn('deprecated call');
  console.error('broken state');
  queueMicrotask(() => {
    throw new Error('uncaught failure');
  });
`;

test('storybook integration: browser console reports warnings, errors, and page errors', async ({
  playwright,
  launchOptions,
}) => {
  await withControl(playwright, launchOptions, async ({ page, tracker }) => {
    await page.evaluate(EMIT_CONSOLE_PROBLEMS);
    await expect.poll(() => tracker.entries().length).toBe(3);
    expect(tracker.entries().map((entry) => entry.kind)).toEqual([
      'warning',
      'error',
      'pageerror',
    ]);
    expect(tracker.problems().join('\n')).toContain('deprecated call');
    expect(tracker.problems().join('\n')).toContain('broken state');
    expect(tracker.problems().join('\n')).toContain('uncaught failure');
  });
});
