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
import { monotonicClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { RewardProviderRoot } from '@pkgs/device-client-ts/solid';
import { webRewards } from '@pkgs/device-client-ts/wall-h5-reward';
import {
  createBrowserScript,
  renderApplication,
} from '@pkgs/ui-shell-client-ts/browser-entry';
import {
  BrowserOpening,
  useBrowserOpening,
} from '@pkgs/ui-shell-client-ts/opening';
import { createEffect, onCleanup } from 'solid-js';
import { loadPlatformPorts } from './load-platform-ports';

const offline = wallOfflineNetworkController();
const platform = await loadPlatformPorts();
const http = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init),
};
const clientEnv = wallClientEnv({
  http,
  ...(platform && { platform }),
  room: wallSpaceRoomTransport(http.fetch),
  offline,
});

const root = document.getElementById('root');
if (root === null) {
  throw new Error('#root element missing from index.html');
}

const appSubs = deferredModule(
  () => import('@libs/runtime-shared-ts/app-subs-boot')
);
onAppGamePluginsLoaded(() => {
  void appSubs.peek()?.loadBootGamePlugins();
});

const client = createClient(clientEnv, {
  subs: APP_SUB_CLIENTS,
  loadApp: () => appSubs.load().then((loaded) => loaded.APP),
  poolGlobalKey: `__${technicalKey('sync_engine_pool', '_')}__`,
  offlineController: offline,
});

if (!platform) {
  window.addEventListener('pagehide', () => {
    void client.close();
  });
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
  let timerId: unknown;
  const listeners = new AbortController();
  const clear = (): void => {
    if (armed) wallTimers.clearTimeout(timerId);
    armed = false;
    listeners.abort();
  };
  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true;
    clear();
  };
  const finish = (): void => {
    if (cancelled) return;
    cancelled = true;
    clear();
    fn();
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
  createEffect(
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
  const rewards = platform ? platform.rewards : webRewards(createBrowserScript);
  return (
    <RewardProviderRoot value={rewards}>
      <client.App />
    </RewardProviderRoot>
  );
}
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
