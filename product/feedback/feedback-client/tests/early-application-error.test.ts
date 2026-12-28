// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { bugReportsOf } from '@product/feedback-client/request-bug-report';
import { bootBrowserBugReports } from '@product/feedback-client/wall';
import { usePageEvents } from './support';

const teardown: { dispose: () => void; events: () => void } = {
  dispose: () => undefined,
  events: () => undefined,
};

afterEach(() => {
  teardown.dispose();
  teardown.dispose = () => undefined;
  teardown.events();
  teardown.events = () => undefined;
  for (const el of document.querySelectorAll(
    '[data-component="BugReportHost"]'
  ))
    el.remove();
});

async function waitForBugReports(): Promise<
  NonNullable<ReturnType<typeof bugReportsOf>>
> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const mounted = bugReportsOf(document);
    if (mounted !== null) return mounted;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(
    'bug reports did not mount after early applicationErrorEvent'
  );
}

function readReportJson(body: RequestInit['body']): string {
  if (!(body instanceof FormData)) return '';
  const entry = body.get('report');
  return typeof entry === 'string' ? entry : '';
}

test('early applicationErrorEvent before feedback boot is buffered and recorded in bug reports', async () => {
  let submittedJson = '';
  teardown.dispose = bootBrowserBugReports({
    build: 'test-build',
    endpoint: 'https://api.example/api/bug-reports',
    applicationErrorEvent: 'product-crash',
    http: {
      fetch: async (_input, init) => {
        submittedJson = readReportJson(init?.body);
        return new Response(JSON.stringify({ id: 'report-1' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      },
    },
    startApplication: async () => {
      document.dispatchEvent(
        new CustomEvent('product-crash', {
          detail: new Error('SpaceModule is not loaded yet'),
        })
      );
    },
  });

  const reports = await waitForBugReports();
  await reports.controller.ready;
  await reports.controller.open();
  reports.controller.describe('Crashed on boot');
  await reports.controller.send();

  expect(submittedJson).toContain('SpaceModule is not loaded yet');
  expect(submittedJson).toContain('"kind":"trouble"');
});

test('an early assertion queues one minimal issue and an immediate feedback request still opens', async () => {
  const submissions: string[] = [];
  const message =
    'native SQLite transactions must not overlap on one connection';
  const error = new Error(message);
  error.name = 'AssertCrashError';
  error.stack =
    'private text\nrun@capacitor://localhost/assets/app-3abc.js:31:43';
  teardown.dispose = bootBrowserBugReports({
    build: 'abc1234',
    endpoint: 'https://api.example/api/bug-reports',
    applicationErrorEvent: 'product-crash',
    automaticCrashes: true,
    http: {
      fetch: async (_input, init) => {
        submissions.push(readReportJson(init?.body));
        return new Response(null, { status: 201 });
      },
    },
    startApplication: async () => {
      document.dispatchEvent(
        new CustomEvent('product-crash', { detail: error })
      );
      document.dispatchEvent(new CustomEvent('bug-report:open'));
      document.dispatchEvent(
        new CustomEvent('product-crash', { detail: error })
      );
    },
  });
  const { controller } = await waitForBugReports();
  await controller.ready;
  for (let attempt = 0; attempt < 100 && submissions.length === 0; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  await controller.settled();
  expect(controller.state().open).toBe(true);
  expect(submissions).toHaveLength(1);
  const report = submissions[0] ?? '';
  expect(report).toContain(message);
  expect(report).toContain('abc1234');
  expect(report).toContain('app-3abc.js:31:43');
  expect(report).not.toContain('private text');
  expect(report).not.toContain('localhost');
  expect(report).not.toContain('navigation');
});

// regression: early-failure-blamed-on-the-reporter
test('early failures that are no errors are reported as what they were, not as an error the reporter made', async () => {
  const submissions: string[] = [];
  teardown.events = usePageEvents();
  teardown.dispose = bootBrowserBugReports({
    build: 'abc1234',
    endpoint: 'https://api.example/api/bug-reports',
    automaticCrashes: true,
    http: {
      fetch: async (_input, init) => {
        submissions.push(readReportJson(init?.body));
        return new Response(null, { status: 201 });
      },
    },
    startApplication: async () => {
      window.dispatchEvent(
        new ErrorEvent('error', {
          message: 'ResizeObserver loop limit exceeded',
        })
      );
      window.dispatchEvent(
        new ErrorEvent('error', {
          message: 'private text',
          filename: 'https://app.example/assets/boot-9f.js',
          lineno: 7,
          colno: 21,
        })
      );
      window.dispatchEvent(
        Object.assign(new Event('unhandledrejection'), {
          reason: { secret: 'private text' },
        })
      );
    },
  });
  const { controller } = await waitForBugReports();
  await controller.ready;
  for (let attempt = 0; attempt < 100 && submissions.length < 2; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  await controller.settled();
  expect(submissions).toHaveLength(2);
  const sent = submissions.join('\n');
  expect(sent).toContain(
    'An uncaught error with only a message\\nboot-9f.js:7:21'
  );
  expect(sent).toContain(
    'An unhandled rejection with Object instead of an error'
  );
  expect(sent).not.toContain('private');
  expect(sent).not.toContain('wall-boot');
});
