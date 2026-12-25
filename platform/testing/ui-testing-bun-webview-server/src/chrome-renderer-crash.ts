import type {
  BunWebView,
  BunWebViewClick,
} from '@platform/ui-testing-bun-webview-shared/bun-webview-host';
import { passClick } from '@platform/ui-testing-bun-webview-shared/bun-webview-host';

type ChromeView = BunWebView &
  Pick<Bun.WebView, 'url' | 'title' | 'loading' | 'cdp'>;

function chromeRendererCrash(view: EventTarget) {
  let crash: Error | null = null;
  const waiting = new Set<(error: Error) => void>();
  view.addEventListener('Inspector.targetCrashed', () => {
    crash ??= new Error(
      "The page's renderer crashed (Chrome Inspector.targetCrashed)"
    );
    for (const reject of waiting) reject(crash);
    waiting.clear();
  });
  return <T>(call: () => Promise<T>): Promise<T> => {
    if (crash !== null) return Promise.reject(crash);
    return new Promise<T>((resolve, reject) => {
      waiting.add(reject);
      const settle = () => waiting.delete(reject);
      try {
        call().then(resolve, reject).finally(settle);
      } catch (error) {
        settle();
        reject(error);
      }
    });
  };
}

export function crashAwareView(view: EventTarget & ChromeView): ChromeView {
  const settle = chromeRendererCrash(view);
  return {
    get url() {
      return view.url;
    },
    get title() {
      return view.title;
    },
    get loading() {
      return view.loading;
    },
    navigate: (url) => settle(() => view.navigate(url)),
    evaluate: (script) => settle(() => view.evaluate(script)),
    click: (...click: BunWebViewClick) => settle(() => passClick(view, click)),
    press: (key) => settle(() => view.press(key)),
    screenshot: () => settle(() => view.screenshot()),
    cdp: <T>(method: string, params?: Record<string, unknown>) =>
      settle(() => view.cdp<T>(method, params)),
    close: () => view.close(),
  };
}
