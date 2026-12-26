// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { bugReportsOf } from '@product/feedback-client/request-bug-report';
import { bootBrowserBugReports } from '@product/feedback-client/wall';

const teardown: { dispose: () => void } = { dispose: () => undefined };

afterEach(() => {
  teardown.dispose();
  teardown.dispose = () => undefined;
  for (const el of document.querySelectorAll(
    '[data-component="BugReportHost"]'
  ))
    el.remove();
});

async function waitForBugReports(): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (bugReportsOf(document) !== null) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('bug reports did not mount after the opening turn');
}

async function wallSource(): Promise<string> {
  return await Bun.file(new URL('../src/wall.ts', import.meta.url)).text();
}

test('opening the app leaves bug-report boot until after the usable turn', async () => {
  const source = await wallSource();
  expect(source).toContain('FEEDBACK_READY_EVENT, loadAfterPaint');
  expect(source).toContain('cancelPaint = afterUsableTurn(loadNow)');

  teardown.dispose = bootBrowserBugReports({
    build: 'test-build',
    endpoint: 'https://api.example/api/bug-reports',
    http: {
      fetch: async () => new Response(null, { status: 204 }),
    },
    startApplication: async () => {
      document.dispatchEvent(new CustomEvent('feedback:app-usable'));
    },
  });

  await waitForBugReports();
  expect(bugReportsOf(document)).not.toBeNull();
});

test('an early crash still mounts bug reports before the next turn', async () => {
  teardown.dispose = bootBrowserBugReports({
    build: 'test-build',
    endpoint: 'https://api.example/api/bug-reports',
    applicationErrorEvent: 'product-crash',
    http: {
      fetch: async () => new Response(null, { status: 204 }),
    },
    startApplication: async () => {
      document.dispatchEvent(
        new CustomEvent('product-crash', {
          detail: new Error('SpaceModule is not loaded yet'),
        })
      );
    },
  });

  await waitForBugReports();
  expect(bugReportsOf(document)).not.toBeNull();
});
