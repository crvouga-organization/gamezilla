import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { browserCallDiagnostics } from '@platform/ui-testing-bun-webview-server/browser-call-diagnostics';
import { chromeDocumentVisibility } from '@platform/ui-testing-bun-webview-server/chrome-document-visibility';
import { crashAwareView } from '@platform/ui-testing-bun-webview-server/chrome-renderer-crash';

function crashingView() {
  const events = new EventTarget();
  const sent: string[] = [];
  const silent = <T = never>() => new Promise<T>(() => {});
  const view = Object.assign(events, {
    url: 'https://accounts.test/authorize',
    title: 'App',
    loading: false,
    navigate: silent,
    evaluate: silent,
    click: silent,
    press: silent,
    screenshot: silent,
    close: () => {},
    cdp: <T = never>(method: string) => {
      sent.push(method);
      return silent<T>();
    },
  });
  return {
    view,
    sent,
    crash: () =>
      events.dispatchEvent(new MessageEvent('Inspector.targetCrashed')),
  };
}

// regression: crashed-renderer-hangs-page-calls
test('a document visibility read pending when the renderer crashes fails with the crash, and later reads send nothing', async () => {
  const time = createHarnessClock();
  const diagnostics = browserCallDiagnostics(time.clock, time.timers);
  const { view, sent, crash } = crashingView();
  const read = chromeDocumentVisibility(crashAwareView(view), diagnostics);
  const pending = read('document.body !== null');
  crash();
  await expect(pending).rejects.toThrow("The page's renderer crashed");
  await expect(read('document.body !== null')).rejects.toThrow(
    "The page's renderer crashed"
  );
  expect(sent).toEqual(['Runtime.evaluate']);
});

test('a page call that answers before any crash keeps its answer', async () => {
  const { view } = crashingView();
  const answering = Object.assign(view, {
    evaluate: () => Promise.resolve(true),
  });
  expect(await crashAwareView(answering).evaluate('true')).toBe(true);
});

test('a click reaches the browser with the limit it was given', async () => {
  const time = createHarnessClock();
  const { view } = crashingView();
  const clicks: unknown[] = [];
  const clicked = Object.assign(view, {
    click: async (...click: unknown[]) => {
      clicks.push(click);
    },
  });
  const passedOn = browserCallDiagnostics(time.clock, time.timers).view(
    crashAwareView(clicked),
    'opener'
  );
  await passedOn.click('#continue');
  await passedOn.click('#continue', { timeout: 2_000 });
  await passedOn.click(10, 20);
  await passedOn.click(10, 20, { button: 'right' });
  expect(clicks).toEqual([
    ['#continue'],
    ['#continue', { timeout: 2_000 }],
    [10, 20],
    [10, 20, { button: 'right' }],
  ]);
});
