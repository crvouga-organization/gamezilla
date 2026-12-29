import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { BunWebView } from '@platform/ui-testing-bun-webview-shared/bun-webview-host';
import { nativeClick } from '@platform/ui-testing-bun-webview-shared/native-click';
import { Window } from 'happy-dom';

test('a trusted nested-target click remains acknowledged after its handler removes its ancestors', async () => {
  // regression: browser-click-acknowledgement-after-target-removal
  const window = new Window();
  window.document.body.innerHTML =
    '<section data-testid="edition"><button data-testid="content-start-attempt"><span>Start a new attempt</span></button></section>';
  const button = present(
    window.document.querySelector('button'),
    "window.document.querySelector('button')"
  );
  const label = present(
    window.document.querySelector('span'),
    "window.document.querySelector('span')"
  );
  let clicks = 0;
  button.addEventListener('click', () => {
    clicks++;
    present(button.parentElement, 'button.parentElement').removeAttribute(
      'data-testid'
    );
    present(button.parentElement, 'button.parentElement').remove();
  });
  const view: BunWebView = {
    navigate: async () => undefined,
    press: async () => undefined,
    screenshot: async () => new Uint8Array(),
    close: () => undefined,
    evaluate: async (script: string) => window.eval(script),
    click: async () => {
      const event = new window.MouseEvent('click', {
        bubbles: true,
        composed: true,
      });
      Object.defineProperty(event, 'isTrusted', { value: true });
      label.dispatchEvent(event);
    },
  };
  try {
    await nativeClick(
      view,
      '[data-testid="edition"] [data-testid="content-start-attempt"]',
      'primary',
      'click'
    );
    expect(clicks).toBe(1);
    expect(window.document.querySelector('section')).toBeNull();
  } finally {
    await window.happyDOM.close();
  }
});

test('a press still queued in a busy page is awaited, not sent a second time', async () => {
  // regression: browser-tap-resends-queued-press
  const window = new Window();
  window.document.body.innerHTML =
    '<button data-testid="content-draft-1">Draft</button>';
  let opened = 0;
  present(
    window.document.body.querySelector('button'),
    "window.document.body .querySelector('button')"
  ).addEventListener('click', () => {
    opened++;
    window.document.body.innerHTML =
      '<section data-testid=""><h3>Draft details</h3></section>';
  });
  const trusted = (type: string) => {
    const event = new window.MouseEvent(type, {
      bubbles: true,
      composed: true,
    });
    Object.defineProperty(event, 'isTrusted', { value: true });
    return event;
  };
  let sends = 0;
  const view: BunWebView = {
    navigate: async () => undefined,
    press: async () => undefined,
    screenshot: async () => new Uint8Array(),
    close: () => undefined,
    evaluate: async (script: string) => window.eval(script),
    click: async () => {
      sends++;
      window.setTimeout(() => {
        const under = window.document.body.firstElementChild;
        for (const type of [
          'pointerdown',
          'mousedown',
          'pointerup',
          'mouseup',
          'click',
        ])
          under.dispatchEvent(trusted(type));
      }, 150);
    },
  };
  try {
    await nativeClick(
      view,
      '[data-testid="content-draft-1"]',
      'primary',
      'click'
    );
    expect(sends).toBe(1);
    expect(opened).toBe(1);
  } finally {
    await window.happyDOM.close();
  }
});

function trustedEvents(window: Window) {
  return (type: string) => {
    const event = new window.MouseEvent(type, {
      bubbles: true,
      composed: true,
    });
    Object.defineProperty(event, 'isTrusted', { value: true });
    return event;
  };
}

function pageView(window: Window, click: () => void): BunWebView {
  return {
    navigate: async () => undefined,
    press: async () => undefined,
    screenshot: async () => new Uint8Array(),
    close: () => undefined,
    evaluate: async (script: string) => window.eval(script),
    click: async () => click(),
  };
}

test('a press that switches its own button off is not sent again', async () => {
  // regression: last-step-of-a-stepper-pressed-forever
  const window = new Window();
  window.document.body.innerHTML = '<button data-testid="lower">-</button>';
  const button = present(
    window.document.querySelector('button'),
    'the button that lowers'
  );
  button.addEventListener('pointerdown', () => {
    button.disabled = true;
  });
  const trusted = trustedEvents(window);
  let sends = 0;
  try {
    await nativeClick(
      pageView(window, () => {
        sends++;
        button.dispatchEvent(trusted('pointerdown'));
      }),
      '[data-testid="lower"]',
      'primary',
      'click'
    );
    expect(sends).toBe(1);
  } finally {
    await window.happyDOM.close();
  }
});

test('a press on a button that something else switches off is sent again', async () => {
  const window = new Window();
  window.document.body.innerHTML = '<button data-testid="save">Save</button>';
  const button = present(
    window.document.querySelector('button'),
    'the button that saves'
  );
  const trusted = trustedEvents(window);
  let sends = 0;
  let saved = 0;
  button.addEventListener('click', () => {
    saved++;
  });
  const switchOff = () => {
    button.disabled = true;
  };
  const press = () => {
    sends++;
    button.disabled = false;
    button.dispatchEvent(trusted('pointerdown'));
    if (sends === 1) window.setTimeout(switchOff, 10);
    else
      for (const type of ['pointerup', 'click'])
        button.dispatchEvent(trusted(type));
  };
  try {
    await nativeClick(
      pageView(window, press),
      '[data-testid="save"]',
      'primary',
      'click'
    );
    expect([sends, saved]).toEqual([2, 1]);
  } finally {
    await window.happyDOM.close();
  }
});
