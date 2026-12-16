// @io-wall-ok clock network

import { bootBrowserObservability } from '@libs/app-root-client-ts/boot-browser-observability';
import {
  createClient,
  deferredModule,
} from '@libs/app-root-client-ts/create-client';
import {
  wallClientEnv,
  wallWebAnimationFramePort,
} from '@libs/app-root-client-ts/wall-client-env';
import { wallOfflineNetworkController } from '@libs/app-root-client-ts/wall-offline-network';
import { prepareOfflinePlay } from '@libs/app-root-client-ts/wall-offline-play';
import { technicalKey } from '@libs/product-identity-shared-ts/technical-names';
import {
  APP_SUB_CLIENTS,
  onAppGamePluginsLoaded,
  preloadNavigation,
} from '@libs/runtime-client-ts/app-sub-clients';
import { wallSpaceRoomTransport } from '@libs/spaces-client-ts/wall-room-transport';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { monotonicClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import {
  BrowserOpening,
  useBrowserOpening,
} from '@pkgs/ui-shell-client-ts/opening';
import { renderApplication } from '@pkgs/ui-shell-client-ts/workspace-entry';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';
import './polyfill-entry';

const appSubs = deferredModule(() =>
  import('@libs/runtime-shared-ts/app-subs-boot').then((loaded) => {
    document.dispatchEvent(new Event('product-ready'));
    return loaded;
  })
);
onAppGamePluginsLoaded(() => {
  void appSubs.peek()?.loadBootGamePlugins();
});

const root = document.getElementById('root');
assert.ok(root !== null, 'root element is missing');

const offline = wallOfflineNetworkController();
const http = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init),
};
const env = wallClientEnv({
  http,
  room: wallSpaceRoomTransport(http.fetch),
  offline,
});
const client = createClient(env, {
  subs: APP_SUB_CLIENTS,
  loadApp: () => appSubs.load().then((loaded) => loaded.APP),
  poolGlobalKey: `__${technicalKey('sync_engine_pool', '_')}__`,
  offlineController: offline,
});

function createAfterRevealLoader() {
  let revealed = false;
  let disposed = false;
  let cancelSchedule: (() => void) | undefined;
  let waiters: Array<() => void> = [];
  const flush = (): void => {
    cancelSchedule = undefined;
    if (disposed || revealed) return;
    revealed = true;
    for (const notify of waiters.splice(0)) notify();
  };
  const scheduleReveal = (
    opening: ReturnType<typeof useBrowserOpening>
  ): void => {
    const runAfterReveal = (): void => {
      if (disposed) return;
      if (typeof requestIdleCallback === 'function') {
        const id = requestIdleCallback(flush, { timeout: 1_500 });
        cancelSchedule = () => cancelIdleCallback(id);
      } else {
        const id = setTimeout(flush, 150);
        cancelSchedule = () => clearTimeout(id);
      }
    };
    if (opening) opening.afterReveal(runAfterReveal);
    else runAfterReveal();
  };
  const deferUiAgent = <T,>(load: () => Promise<T>) =>
    deferredModule(
      () =>
        new Promise<T>((resolve, reject) => {
          if (disposed) return;
          const start = (): void => {
            if (!disposed) void load().then(resolve, reject);
          };
          if (revealed) start();
          else waiters.push(start);
        })
    );
  const dispose = (): void => {
    disposed = true;
    cancelSchedule?.();
    cancelSchedule = undefined;
    waiters = [];
  };
  return { scheduleReveal, deferUiAgent, dispose };
}

function AppBoot(props: {
  readonly scheduleAgentReveal: (
    opening: ReturnType<typeof useBrowserOpening>
  ) => void;
  readonly onDisposeAgent: () => void;
}): JSX.Element {
  const opening = useBrowserOpening();
  props.scheduleAgentReveal(opening);
  opening?.afterReveal(() => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => void preloadNavigation(), { timeout: 1_500 });
    } else {
      setTimeout(() => void preloadNavigation(), 150);
    }
  });
  opening?.afterReveal(() => env.audio.prepareForInteraction?.());
  prepareOfflinePlay(opening, offline, env.network);
  bootBrowserObservability({
    monotonicNow: monotonicClock.now,
    env,
    offline,
    timeOriginMs: performance.timeOrigin,
    startWhen: (start) =>
      opening === null
        ? start()
        : opening.afterReveal(() => {
            wallTimers.setTimeout(start, 0);
          }),
  });
  const onPageHide = (): void => {
    void client.close();
  };
  window.addEventListener('pagehide', onPageHide);
  onCleanup(() => {
    window.removeEventListener('pagehide', onPageHide);
    props.onDisposeAgent();
    void client.close();
  });
  return <client.App />;
}

function renderAppBoot(root: HTMLElement): void {
  root.replaceChildren();
  const uiAgent = createAfterRevealLoader();
  const dispose = renderApplication(
    () => (
      <BrowserOpening
        root={root}
        timers={wallTimers}
        frames={wallWebAnimationFramePort()}
      >
        <AppBoot
          scheduleAgentReveal={uiAgent.scheduleReveal}
          onDisposeAgent={uiAgent.dispose}
        />
      </BrowserOpening>
    ),
    root,
    uiAgent.deferUiAgent
  );
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      uiAgent.dispose();
      dispose();
    });
  }
}

renderAppBoot(root);
