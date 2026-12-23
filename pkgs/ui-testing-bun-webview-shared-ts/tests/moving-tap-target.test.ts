// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { BunWebviewDriver } from '@pkgs/ui-testing-bun-webview-shared-ts/bun-webview-driver';
import type { BunWebView } from '@pkgs/ui-testing-bun-webview-shared-ts/bun-webview-host';
import { type Element, Window } from 'happy-dom';

function trustedClick(window: Window, target: Element) {
  const event = new window.MouseEvent('click', {
    bubbles: true,
    composed: true,
  });
  Object.defineProperty(event, 'isTrusted', { value: true });
  target.dispatchEvent(event);
}

function prepareButton(window: Window) {
  const target = present(
    window.document.querySelector('button'),
    "window.document.querySelector('button')"
  );
  target.scrollIntoView = () => undefined;
  target.getBoundingClientRect = () => new window.DOMRect(0, 100, 100, 40);
  window.document.elementFromPoint = () => target;
}

async function tapReplacedButton(control: string, frames: boolean) {
  const window = new Window();
  const markup = `<button data-testid="${control}">Continue</button>`;
  window.document.body.innerHTML = markup;
  prepareButton(window);
  Object.defineProperty(window, 'requestAnimationFrame', {
    value: (callback: (timestamp: number) => void) => {
      if (frames) queueMicrotask(() => callback(0));
    },
  });
  let clicks = 0;
  const view: BunWebView = {
    navigate: () => Promise.resolve(undefined),
    close: () => undefined,
    press: () => Promise.resolve(undefined),
    screenshot: () => Promise.resolve(new Uint8Array()),
    evaluate: async (script) => {
      if (
        !script.includes('document.elementFromPoint') &&
        script.includes('getComputedStyle')
      )
        return true;
      const result: unknown = await window.eval(script);
      if (script.includes('document.elementFromPoint')) {
        window.document.body.innerHTML = markup;
        prepareButton(window);
      }
      return result;
    },
    click: (selector: string | number) =>
      new Promise<void>((resolve) => {
        const target =
          typeof selector === 'string'
            ? window.document.querySelector(selector)
            : null;
        if (target === null)
          throw new Error(
            'the marked button was replaced before native dispatch'
          );
        trustedClick(window, target);
        clicks += 1;

        resolve();
      }),
  };
  try {
    await new BunWebviewDriver({ view, timers: createHarnessClock().timers })
      .get(control)
      .tap({ timeoutMs: 15_000 });
    expect(clicks).toBe(1);
  } finally {
    await window.happyDOM.close();
  }
}

// regression: browser-tap-detached-unique-marker
test('a replaced unique attempt button remains the logical tap target', async () => {
  await tapReplacedButton('content-start-attempt', true);
});

// regression: isolated-google-tap-waits-for-frame
test('the Google sign-in tap reaches its button once while animation frames are paused', async () => {
  await tapReplacedButton('auth-method-google', false);
});

function lateNoticeWindow() {
  const window = new Window();
  window.document.body.innerHTML =
    '<button data-testid="content-create-pack" style="display:none">Covered screen</button><button id="target" data-testid="content-create-pack">Create pack</button><button id="other">Other action</button>';
  const target = present(
    window.document.querySelector('#target'),
    "window.document.querySelector('#target')"
  );
  const other = present(
    window.document.querySelector('#other'),
    "window.document.querySelector('#other')"
  );
  return { window, target, other };
}

function assertSingleCreatedTap(
  view: BunWebView,
  window: ReturnType<typeof lateNoticeWindow>['window'],
  counts: () => { created: number; unintended: number; clicks: number }
): Promise<void> {
  return new BunWebviewDriver({ view, timers: createHarnessClock().timers })
    .get('content-create-pack')
    .tap()
    .then(() => {
      expect(counts()).toEqual({ created: 1, unintended: 0, clicks: 1 });
      expect(
        window.document.querySelector('[data-ui-testing-press-target]')
      ).toBeNull();
    });
}

test('a late offline notice cannot redirect a draft creation tap', async () => {
  // regression: browser-tap-stale-target-coordinates
  const { window, target, other } = lateNoticeWindow();
  let top = 100;
  target.scrollIntoView = () => undefined;
  target.getBoundingClientRect = () => new window.DOMRect(0, top, 100, 40);
  Object.defineProperty(window, 'requestAnimationFrame', {
    value: (callback: (timestamp: number) => void) =>
      queueMicrotask(() => callback(0)),
  });
  window.document.elementFromPoint = (_x, y) =>
    y >= top && y < top + 40 ? target : other;
  let created = 0;
  let unintended = 0;
  let clicks = 0;
  const view: BunWebView = {
    navigate: () => Promise.resolve(undefined),
    close: () => undefined,
    press: () => Promise.resolve(undefined),
    screenshot: () =>
      new Promise((resolve) => {
        resolve(new Uint8Array());
      }),
    evaluate: async (script) => {
      if (
        !script.includes('document.elementFromPoint') &&
        script.includes('getComputedStyle')
      )
        return true;
      const result: unknown = await window.eval(script);
      if (script.includes('document.elementFromPoint')) top += 160;
      return result;
    },
    click: (selectorOrX: string | number, y?: number) =>
      new Promise<void>((resolve) => {
        const hit =
          typeof selectorOrX === 'string'
            ? window.document.querySelector(selectorOrX)
            : window.document.elementFromPoint(
                selectorOrX,
                present(y, 'click y')
              );
        if (hit) trustedClick(window, hit);
        if (hit === target) created += 1;
        else unintended += 1;
        clicks += 1;

        resolve();
      }),
  };
  try {
    await assertSingleCreatedTap(view, window, () => ({
      created,
      unintended,
      clicks,
    }));
  } finally {
    await window.happyDOM.close();
  }
});
