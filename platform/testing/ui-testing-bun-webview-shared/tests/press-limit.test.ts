// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { BunWebviewDriver } from '@platform/ui-testing-bun-webview-shared/bun-webview-driver';
import type { BunWebView } from '@platform/ui-testing-bun-webview-shared/bun-webview-host';

const BROWSER_WAITS_MS = 30_000;

function pageWhoseButtonGoesAway(found: string | null) {
  const { clock, timers } = createHarnessClock();
  const sent = Promise.withResolvers<void>();
  const view: BunWebView = {
    navigate: async () => undefined,
    press: async () => undefined,
    screenshot: async () => new Uint8Array(),
    close: () => undefined,
    evaluate: async (script) => {
      if (script.includes('document.elementFromPoint')) return found;
      if (script.includes('__uiTestingPointerCounts')) return [0, 0, 0, 1];
      return true;
    },
    click: (_target: string | number, options?: unknown) =>
      new Promise<void>((_resolve, reject) => {
        const limit =
          typeof options === 'object' && options !== null
            ? Reflect.get(options, 'timeout')
            : undefined;
        timers.setTimeout(
          () => reject(new Error('the button never became pressable')),
          typeof limit === 'number' ? limit : BROWSER_WAITS_MS
        );
        sent.resolve();
      }),
  };
  return { view, clock, timers, sent: sent.promise };
}

const BUTTONS = [
  { button: 'a marked button', found: '[data-ui-testing-press-target="1"]' },
  { button: 'a button found by its name', found: null },
];

for (const { button, found } of BUTTONS)
  for (const { limit, givesUpAfterMs } of [
    { limit: { timeoutMs: 2_000 }, givesUpAfterMs: 2_000 },
    { limit: undefined, givesUpAfterMs: BROWSER_WAITS_MS },
  ])
    test(`a press on ${button} that goes away gives up after ${givesUpAfterMs} ms`, async () => {
      const { view, clock, timers, sent } = pageWhoseButtonGoesAway(found);
      let outcome = 'waiting';
      const press = new BunWebviewDriver({ view, timers })
        .get('nav-back')
        .tap(limit)
        .catch((error: Error) => {
          outcome = error.message;
        });
      await sent;
      clock.advance(givesUpAfterMs - 1);
      expect(clock.pendingOneShotCount()).toBe(1);
      expect(outcome).toBe('waiting');
      clock.advance(1);
      await press;
      expect(outcome).toContain('the button never became pressable');
    });
