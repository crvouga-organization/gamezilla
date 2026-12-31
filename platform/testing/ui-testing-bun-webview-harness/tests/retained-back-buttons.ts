// @io-wall-ok timers
import { runInThisContext } from 'node:vm';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { BunWebviewDriver } from '@platform/ui-testing-bun-webview-shared/bun-webview-driver';
import { trustedClick, webViewStub } from './web-view-support';

type BackButtons = {
  readonly hidden: HTMLElement;
  readonly visible: HTMLElement;
};

export type Retained = 'hidden' | 'collapsed';

const RETAINED_PANE: Readonly<Record<Retained, string>> = {
  hidden: 'hidden inert aria-hidden="true" style="display:none"',
  collapsed: 'style="width:0;height:0;overflow:hidden"',
};

function mountAccountOverRetainedSettings(retained: Retained): BackButtons {
  document.body.innerHTML = `
    <div ${RETAINED_PANE[retained]}>
      <section data-screen="more">
        <button data-testid="nav-back" id="hidden-back">Settings back</button>
      </section>
    </div>
    <section data-screen="account">
      <button data-testid="nav-back" id="visible-back">Account back</button>
    </section>`;
  const hidden = present(document.getElementById('hidden-back'), 'hidden back');
  const visible = present(
    document.getElementById('visible-back'),
    'visible back'
  );
  hidden.scrollIntoView = () => {};
  visible.scrollIntoView = () => {};
  hidden.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  visible.getBoundingClientRect = () => new DOMRect(8, 8, 44, 44);
  return { hidden, visible };
}

function recordTrustedPress(visible: HTMLElement): void {
  const counts = Reflect.get(window, '__uiTestingPointerCounts');
  if (counts !== undefined && counts !== null) {
    counts.down += 1;
    counts.up += 1;
    counts.mouse += 1;
    counts.click += 1;
  }
  trustedClick(visible);
}

export async function tapVisibleAccountBack(
  retained: Retained
): Promise<readonly string[]> {
  const { visible } = mountAccountOverRetainedSettings(retained);
  const clicks: string[] = [];
  let frames = 0;
  const previousFrame = globalThis.requestAnimationFrame;
  const previousHit = document.elementFromPoint;
  document.elementFromPoint = () => (frames < 40 ? document.body : visible);
  globalThis.requestAnimationFrame = (callback) => {
    frames += 1;
    queueMicrotask(() => callback(0));
    return 1;
  };
  Reflect.deleteProperty(window, '__uiTestingPointerCounts');
  const view = webViewStub({
    evaluate: async (script: string) => runInThisContext(script),
    click: async (target) => {
      if (typeof target !== 'string') throw new Error('expected selector');
      const node = document.querySelector(target);
      clicks.push(node?.id ?? 'missing');
      if (node !== visible)
        throw new Error(
          'timeout waiting for \'[data-testid="nav-back"]\' to be actionable'
        );
      recordTrustedPress(visible);
    },
  });
  try {
    await new BunWebviewDriver({
      view,
      ...createHarnessClock(),
    })
      .get('nav-back')
      .tap({ timeoutMs: 2000 });
    return clicks;
  } finally {
    globalThis.requestAnimationFrame = previousFrame;
    document.elementFromPoint = previousHit;
    Reflect.deleteProperty(window, '__uiTestingPointerCounts');
  }
}
