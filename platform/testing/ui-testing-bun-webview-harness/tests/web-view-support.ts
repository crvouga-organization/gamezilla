import type { BunWebView } from '@platform/ui-testing-bun-webview-shared/bun-webview-host';

export type WebViewMethods = {
  readonly navigate: (url: string) => Promise<void>;
  readonly click: (target: string | number, y?: number) => Promise<void>;
  readonly press: (key: string) => Promise<void>;
  readonly evaluate: (script: string) => Promise<unknown>;
  readonly screenshot: () => Promise<Uint8Array>;
  readonly close: () => void;
};

function notImplemented(method: string): () => Promise<never> {
  return () => Promise.reject(new Error(`test web view has no ${method}`));
}

export function webViewStub(parts: Partial<WebViewMethods> = {}): BunWebView {
  const click = parts.click ?? notImplemented('click');
  return {
    navigate: parts.navigate ?? notImplemented('navigate'),
    click: (target: string | number, detail?: unknown) =>
      click(target, typeof detail === 'number' ? detail : undefined),
    press: parts.press ?? notImplemented('press'),
    evaluate: parts.evaluate ?? notImplemented('evaluate'),
    screenshot: parts.screenshot ?? notImplemented('screenshot'),
    close: parts.close ?? (() => undefined),
  };
}

export function trustedClick(target: Element): void {
  const event = new MouseEvent('click', { bubbles: true, composed: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  target.dispatchEvent(event);
}

export function trustedPress(key: string): void {
  const target = document.activeElement ?? document.body;
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, 'isTrusted', { value: true });
  const accepted = target.dispatchEvent(event);
  if (accepted && key === 'Enter' && target.matches('button'))
    trustedClick(target);
}

export function microtaskFrames(
  frames: Set<number>
): (callback: FrameRequestCallback) => number {
  let sequence = 0;
  return (callback) => {
    const frame = ++sequence;
    frames.add(frame);
    queueMicrotask(() => {
      if (frames.delete(frame)) callback(0);
    });
    return frame;
  };
}
