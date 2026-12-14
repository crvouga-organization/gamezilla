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
import { renderApplication } from '@pkgs/ui-shell-client-ts/browser-entry';
import {
  BrowserOpening,
  useBrowserOpening,
} from '@pkgs/ui-shell-client-ts/opening';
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
function AppBoot() {
  const opening = useBrowserOpening();
  opening?.afterReveal(preloadNavigation);
  opening?.afterReveal(() => clientEnv.audio.prepareForInteraction?.());
  if (platform) {
    const reveal = () => {
      platform.notifyAppReady();
      platform.revealApp();
    };
    if (opening) opening.afterReveal(reveal);
    else reveal();
  }
  prepareOfflinePlay(opening, offline, clientEnv.network);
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
  return <client.App />;
}
const dispose = renderApplication(
  () => (
    <BrowserOpening
      root={root}
      timers={wallTimers}
      frames={wallWebAnimationFramePort()}
    >
      <AppBoot />
    </BrowserOpening>
  ),
  root,
  deferredModule
);
if (import.meta.hot) import.meta.hot.dispose(dispose);
