import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { browserCallDiagnostics } from '@platform/ui-testing-bun-webview-server/browser-call-diagnostics';
import { chromeDocumentVisibility } from '@platform/ui-testing-bun-webview-server/chrome-document-visibility';

function stallingView() {
  const reply = Promise.withResolvers<{ result: { value: boolean } }>();
  const methods: string[] = [];
  let pending = false;
  const view = {
    url: 'https://accounts.test/signin',
    title: 'Sign in',
    loading: false,
    cdp: (method: string) => {
      if (pending) throw new Error('Invalid state: a cdp() is already pending');
      pending = true;
      methods.push(method);
      return reply.promise.finally(() => {
        pending = false;
      });
    },
  };
  return {
    view,
    methods,
    answer: (value: boolean) => reply.resolve({ result: { value } }),
  };
}

// regression: browser-liveness-probe-crash
test('a document visibility read stalled past the slow-call report sends Chrome one command and keeps its verdict', async () => {
  const time = createHarnessClock();
  const diagnostics = browserCallDiagnostics(time.clock, time.timers);
  const { view, methods, answer } = stallingView();
  const read = chromeDocumentVisibility(view, diagnostics);
  const reports: string[] = [];
  const traced = diagnostics.traceCall(
    () => read('document.body !== null'),
    (operation) => reports.push(operation)
  );
  time.clock.advance(20_000);
  answer(true);
  expect(await traced).toBe(true);
  expect(methods).toEqual(['Runtime.evaluate']);
  expect(reports[0]).toStartWith('opener.cdp(Runtime.evaluate)');
});
