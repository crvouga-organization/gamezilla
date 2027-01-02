// @io-wall-ok clock network

import { browserSyncFetch } from '@platform/browser-client/sync-post';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { monotonicClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { installBrowserActors } from '@product/app-actors-client/actor-host';
import { preloadAfterTap } from '@product/app-root-client/after-first-screen-idle';
import { bootBrowserObservability } from '@product/app-root-client/boot-browser-observability';
import {
  createClient,
  deferredModule,
} from '@product/app-root-client/create-client';
import { wallClientEnv } from '@product/app-root-client/wall-client-env';
import { keepMobileAppCurrent } from '@product/app-root-client/wall-mobile-live-updates';
import { wallOfflineNetworkController } from '@product/app-root-client/wall-offline-network';
import { prepareOfflinePlay } from '@product/app-root-client/wall-offline-play';
import {
  APP_SUB_CLIENTS,
  appReleasedAnswers,
  onAppGamePluginsLoaded,
  preloadNavigation,
} from '@product/app-shell-client/app-sub-clients';
import { technicalKey } from '@product/product-identity-shared/technical-names';
import { wallSpaceRoomTransport } from '@product/spaces-client/wall-room-transport';
import { renderApplication } from '@product/ui-shell-client/browser-entry';
import {
  BrowserOpening,
  useBrowserOpening,
} from '@product/ui-shell-client/opening';
import { onCleanup } from 'solid-js';
import { loadPlatformPorts, MOBILE_BUILD } from './load-platform-ports';

const offline = wallOfflineNetworkController();
const platform = await loadPlatformPorts();
const direct = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init),
};
const sync = platform ? undefined : browserSyncFetch(direct.fetch);
if (import.meta.hot && sync) import.meta.hot.dispose(sync.dispose);
const http = sync ?? direct;
const clientEnv = wallClientEnv({
  http,
  ...(platform && { platform }),
  room: wallSpaceRoomTransport(http.fetch),
  offline,
});

const actors = installBrowserActors(
  wallTimers,
  monotonicClock,
  clientEnv.frame
);
export const inspectClientActors = actors.inspect;
export const inspectActorDelivery = actors.inspectDelivery;
sync?.warm();
if (import.meta.hot) import.meta.hot.dispose(actors.dispose);

const root = document.getElementById('root');
if (root === null) {
  throw new Error('#root element missing from index.html');
}

const appSubs = deferredModule(
  () => import('@product/app-shell-shared/app-subs-boot')
);
onAppGamePluginsLoaded(() => {
  void appSubs.peek()?.loadBootGamePlugins();
});

const client = createClient(clientEnv, {
  subs: APP_SUB_CLIENTS,
  loadApp: () => appSubs.load().then((loaded) => loaded.APP),
  releasedAnswers: appReleasedAnswers,
  poolGlobalKey: `__${technicalKey('sync_engine_pool', '_')}__`,
  offlineController: offline,
});

if (!platform) {
  webPageLifecycle().onLeave(() => void client.close());
}

root.replaceChildren();
const POST_REVEAL_IDLE_MS = 5500;

function scheduleAfterRevealOrInteraction(
  opening: ReturnType<typeof useBrowserOpening>,
  fn: () => void,
  delayMs: number
): () => void {
  let cancelled = false;
  let armed = false;
  let cancelPreload: (() => void) | undefined;
  let timerId: unknown;
  const listeners = new AbortController();
  const clear = (): void => {
    if (armed) wallTimers.clearTimeout(timerId);
    armed = false;
    listeners.abort();
  };
  const cancel = (): void => {
    cancelPreload?.();
    if (cancelled) return;
    cancelled = true;
    clear();
  };
  const finish = (): void => {
    if (cancelled) return;
    cancelled = true;
    clear();
    cancelPreload = preloadAfterTap({
      timers: wallTimers,
      frame: clientEnv.frame,
      preload: fn,
    });
  };
  const arm = (): void => {
    if (cancelled) return;
    const opts = { capture: true, passive: true, signal: listeners.signal };
    window.addEventListener('click', finish, opts);
    window.addEventListener('keydown', finish, opts);
    timerId = wallTimers.setTimeout(finish, delayMs);
    armed = true;
  };
  if (opening) opening.afterReveal(arm);
  else arm();
  return cancel;
}

function createAfterRevealLoader() {
  let revealed = false;
  let disposed = false;
  let cancelSchedule: (() => void) | undefined;
  let waiters: (() => void)[] = [];
  const flush = (): void => {
    cancelSchedule = undefined;
    if (disposed || revealed) return;
    revealed = true;
    for (const notify of waiters.splice(0)) notify();
  };
  const scheduleReveal = (
    opening: ReturnType<typeof useBrowserOpening>
  ): void => {
    cancelSchedule?.();
    cancelSchedule = scheduleAfterRevealOrInteraction(
      opening,
      flush,
      POST_REVEAL_IDLE_MS
    );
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
}) {
  const opening = useBrowserOpening();
  createSteadyEffect(
    () => opening,
    (current) => {
      props.scheduleAgentReveal(current);
    }
  );
  const cancelPreload = scheduleAfterRevealOrInteraction(
    opening,
    () => {
      preloadNavigation();
    },
    POST_REVEAL_IDLE_MS
  );
  opening?.afterReveal(() => clientEnv.audio.prepareForInteraction?.());
  if (platform) {
    platform.applyLaunchIcon();
    onCleanup(
      keepMobileAppCurrent(
        platform.lifecycle,
        { timers: wallTimers, now: monotonicClock.now },
        MOBILE_BUILD,
        platform.updater
      )
    );
    const reveal = () => {
      platform.notifyAppReady();
      platform.revealApp();
    };
    if (opening) opening.afterReveal(reveal);
    else reveal();
  }
  prepareOfflinePlay(opening, offline, clientEnv.network, wallTimers);
  bootBrowserObservability({
    monotonicNow: monotonicClock.now,
    env: clientEnv,
    offline,
    timeOriginMs: performance.timeOrigin,
    startWhen: (start) => {
      if (opening) opening.afterReveal(start);
      else start();
    },
  });
  onCleanup(() => {
    cancelPreload();
    props.onDisposeAgent();
  });
  return <client.App />;
}
const uiAgent = createAfterRevealLoader();
const dispose = renderApplication(
  () => (
    <BrowserOpening root={root} timers={wallTimers} frames={clientEnv.frame}>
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
