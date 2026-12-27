// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { BunWebviewDriver } from '@platform/ui-testing-bun-webview-shared/bun-webview-driver';
import type { BunWebView } from '@platform/ui-testing-bun-webview-shared/bun-webview-host';
import { type Element, Window } from 'happy-dom';

function trustedClick(window: Window, target: Element) {
  const event = new window.MouseEvent('click', {
    bubbles: true,
    composed: true,
  });
  Object.defineProperty(event, 'isTrusted', { value: true });
  target.dispatchEvent(event);
}

async function tapReplacedButton(control: string, frames: boolean) {
  const window = new Window();
  const markup = `<button data-testid="${control}">Continue</button>`;
  window.document.body.innerHTML = markup;
  const prepare = () => {
    const target = present(
      window.document.querySelector('button'),
      "window.document.querySelector('button')"
    );
    target.scrollIntoView = () => undefined;
    target.getBoundingClientRect = () => new window.DOMRect(0, 100, 100, 40);
    window.document.elementFromPoint = () => target;
  };
  prepare();
  Object.defineProperty(window, 'requestAnimationFrame', {
    value: (callback: (timestamp: number) => void) => {
      if (frames) queueMicrotask(() => callback(0));
    },
  });
  let clicks = 0;
  const view: BunWebView = {
    navigate: async () => undefined,
    close: () => undefined,
    press: async () => undefined,
    screenshot: async () => new Uint8Array(),
    evaluate: async (script) => {
      if (
        !script.includes('document.elementFromPoint') &&
        script.includes('getComputedStyle')
      )
        return true;
      const result = await window.eval(script);
      if (script.includes('document.elementFromPoint')) {
        window.document.body.innerHTML = markup;
        prepare();
      }
      return result;
    },
    click: async (selector: string | number) => {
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
    },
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

const DUPLICATE_TAB_MARKUP =
  '<button data-testid="tab-spaces" hidden>Spaces (rail)</button>' +
  '<button id="visible-tab" data-testid="tab-spaces">Spaces</button>';

function stubDuplicateTabWindow(frames: boolean) {
  const window = new Window();
  window.document.body.innerHTML = DUPLICATE_TAB_MARKUP;
  const prepare = () => {
    const visible = window.document.querySelector('#visible-tab');
    if (visible !== null) {
      visible.scrollIntoView = () => undefined;
      visible.getBoundingClientRect = () => new window.DOMRect(0, 100, 100, 40);
    }
    window.document.elementFromPoint = () => visible;
  };
  prepare();
  Object.defineProperty(window, 'requestAnimationFrame', {
    value: (callback: (timestamp: number) => void) => {
      if (frames) queueMicrotask(() => callback(0));
      return 1;
    },
  });
  Object.defineProperty(window, 'cancelAnimationFrame', {
    value: () => undefined,
  });
  return { window, prepare };
}

function isVisibilityOnlyScript(script: string): boolean {
  return (
    !script.includes('document.elementFromPoint') &&
    script.includes('getComputedStyle') &&
    !script.includes('__uiTestingPressVisibility')
  );
}

function isPressableTargetScript(script: string): boolean {
  return (
    script.includes('document.elementFromPoint') &&
    script.includes('__uiTestingPressVisibility') &&
    !script.includes('the element is gone')
  );
}

async function tapReplacedDuplicateControl(options: {
  readonly frames: boolean;
  readonly replace: (window: Window, prepare: () => void) => Promise<void>;
}) {
  const { window, prepare } = stubDuplicateTabWindow(options.frames);
  let clicks = 0;
  let clickedVisible = false;
  const view: BunWebView = {
    navigate: async () => undefined,
    close: () => undefined,
    press: async () => undefined,
    screenshot: async () => new Uint8Array(),
    evaluate: async (script) => {
      if (isVisibilityOnlyScript(script)) return true;
      const result = await window.eval(script);
      if (isPressableTargetScript(script))
        await options.replace(window, prepare);
      return result;
    },
    click: async (selector: string | number) => {
      const target =
        typeof selector === 'string'
          ? window.document.querySelector(selector)
          : null;
      if (target === null)
        throw new Error(
          `timeout waiting for '${String(selector)}' to be actionable`
        );
      clickedVisible = target.id === 'visible-tab';
      trustedClick(window, target);
      clicks += 1;
    },
  };
  try {
    const error = await new BunWebviewDriver({
      view,
      timers: createHarnessClock().timers,
    })
      .get('tab-spaces')
      .tap({ timeoutMs: 10_000 })
      .then(
        () => null,
        (caught: Error) => caught
      );
    return {
      clicks,
      clickedVisible,
      error,
      markerLeft: window.document.querySelector(
        '[data-ui-testing-press-target]'
      ),
      trackingLeft: Reflect.has(window, '__uiTestingPressVisibility'),
    };
  } finally {
    await window.happyDOM.close();
  }
}

// regression: browser-tap-detached-marked-duplicate
test('a replaced visible tab button with a hidden duplicate keeps its tap marker', async () => {
  for (const frames of [true, false]) {
    const result = await tapReplacedDuplicateControl({
      frames,
      replace: async (window, prepare) => {
        window.document.body.innerHTML = DUPLICATE_TAB_MARKUP;
        prepare();
      },
    });
    expect(result).toEqual({
      clicks: 1,
      clickedVisible: true,
      error: null,
      markerLeft: null,
      trackingLeft: false,
    });
  }
});

test('a marked duplicate button that disappears with no replacement still fails cleanly', async () => {
  const result = await tapReplacedDuplicateControl({
    frames: true,
    replace: async (window, prepare) => {
      window.document.body.innerHTML =
        '<button data-testid="tab-spaces" hidden>Spaces (rail)</button>';
      prepare();
    },
  });
  expect(result.clicks).toBe(0);
  expect(result.error?.message).toContain('the element is gone');
  expect(result.markerLeft).toBeNull();
  expect(result.trackingLeft).toBe(false);
});

test('a marked duplicate button replaced in a later flush still receives the tap', async () => {
  const result = await tapReplacedDuplicateControl({
    frames: false,
    replace: async (window, prepare) => {
      window.document.body.innerHTML = '';
      await Promise.resolve();
      window.document.body.innerHTML = DUPLICATE_TAB_MARKUP;
      prepare();
    },
  });
  expect(result).toEqual({
    clicks: 1,
    clickedVisible: true,
    error: null,
    markerLeft: null,
    trackingLeft: false,
  });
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
    navigate: async () => undefined,
    close: () => undefined,
    press: async () => undefined,
    screenshot: async () => new Uint8Array(),
    evaluate: async (script) => {
      if (
        !script.includes('document.elementFromPoint') &&
        script.includes('getComputedStyle')
      )
        return true;
      const result = await window.eval(script);
      if (script.includes('document.elementFromPoint')) top += 160;
      return result;
    },
    click: async (selectorOrX: string | number, y?: unknown) => {
      const hit =
        typeof selectorOrX === 'string'
          ? window.document.querySelector(selectorOrX)
          : window.document.elementFromPoint(
              selectorOrX,
              Number(present(y, 'click y coordinate'))
            );
      if (hit) trustedClick(window, hit);
      if (hit === target) created += 1;
      else unintended += 1;
      clicks += 1;
    },
  };
  try {
    await new BunWebviewDriver({ view, timers: createHarnessClock().timers })
      .get('content-create-pack')
      .tap();
    expect({ created, unintended, clicks }).toEqual({
      created: 1,
      unintended: 0,
      clicks: 1,
    });
    expect(
      window.document.querySelector('[data-ui-testing-press-target]')
    ).toBeNull();
  } finally {
    await window.happyDOM.close();
  }
});
