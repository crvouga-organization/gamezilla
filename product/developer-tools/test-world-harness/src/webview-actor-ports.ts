import { wallTimers } from '@platform/clock-shared/wall-timers';
import { hostLimit } from '@platform/gherkin-shared/failure';
import type { ActorBrowserStorage } from './actor-browser-storage';
import type { ActorAddressBar, ActorNetworkPort } from './harness';
import type { webviewAppBuild } from './webview-app-build';

type DeviceBrowserView = Awaited<
  ReturnType<ActorBrowserStorage['browser']['open']>
>['view'];

export type WebviewView = Pick<
  DeviceBrowserView,
  'documentControls' | 'readyDocument' | 'loadedUrl' | 'navigate' | 'resize'
> & {
  readonly evaluate: (script: string) => Promise<unknown>;
  readonly setOffline?: (offline: boolean) => Promise<boolean>;
};

export type ActorOfflineState = {
  readonly get: () => boolean;
  readonly set: (offline: boolean) => void;
};

const PREFETCH_MAX_ATTEMPTS = 100;
const PREFETCH_POLL_MS = 50;

async function waitForPendingPrefetch(view: WebviewView): Promise<void> {
  for (let attempt = 0; attempt < PREFETCH_MAX_ATTEMPTS; attempt += 1) {
    const state = await view.evaluate(
      "(() => { const s = document.documentElement?.dataset?.appPrefetched ?? null; if (s === 'pending') window.dispatchEvent(new Event('app:prefetch-now')); return s; })()"
    );
    if (state !== 'pending') return;
    await new Promise<void>((resolve) => {
      wallTimers.setTimeout(resolve, PREFETCH_POLL_MS);
    });
  }
}

export function webviewNetworkPort(
  view: WebviewView,
  offlineState?: ActorOfflineState
): ActorNetworkPort {
  let localOffline = offlineState?.get() ?? false;
  const read = (): boolean => offlineState?.get() ?? localOffline;
  const write = (next: boolean): void => {
    localOffline = next;
    offlineState?.set(next);
  };
  const apply = async (next: boolean): Promise<void> => {
    if (next) await waitForPendingPrefetch(view);
    const supported = view.setOffline ? await view.setOffline(next) : false;
    if (!supported) {
      throw hostLimit(
        'this browser host cannot emulate offline network conditions'
      );
    }
    write(next);
  };
  return {
    cut: () => apply(true),
    restore: () => apply(false),
    isOffline: read,
  };
}

export function webviewAddressBar(
  view: Pick<WebviewView, 'evaluate'>
): ActorAddressBar {
  const tellPage = (event: 'blur' | 'focus') => async (): Promise<void> => {
    await view.evaluate(`window.dispatchEvent(new Event('${event}'))`);
  };
  return { select: tellPage('blur'), leave: tellPage('focus') };
}

export function webviewPageActions(
  view: WebviewView,
  webOrigin: string,
  appBuild: ReturnType<typeof webviewAppBuild>,
  isOffline: () => boolean
) {
  const appOrigin = new URL(webOrigin).origin;
  const currentPath = async () =>
    String(
      await view.evaluate('location.pathname + location.search + location.hash')
    );
  const openLink = async (path: string) => {
    if (isOffline()) {
      const loaded = await view.loadedUrl();
      if (URL.canParse(loaded) && new URL(loaded).origin === appOrigin) {
        if ((await currentPath()) === path) return;
        await view.evaluate(
          `window.history.pushState(null, '', ${JSON.stringify(path)}); window.dispatchEvent(new PopStateEvent('popstate'));`
        );
        return;
      }
    }
    await view.navigate(`${webOrigin}${path}`);
    await appBuild.apply();
  };
  const goBack = async () => {
    await view.evaluate('window.history.back()');
  };
  const setViewport = (size: { width: number; height: number }) =>
    view.resize(size.width, size.height);
  return { openLink, goBack, currentPath, setViewport };
}
