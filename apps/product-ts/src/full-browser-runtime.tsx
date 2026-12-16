// @io-wall-ok clock

import { bootBrowserObservability } from '@libs/app-root-client-ts/boot-browser-observability';
import {
  createClient,
  deferredModule,
} from '@libs/app-root-client-ts/create-client';
import { wallClientEnv } from '@libs/app-root-client-ts/wall-client-env';
import { wallOfflineNetworkController } from '@libs/app-root-client-ts/wall-offline-network';
import { prepareOfflinePlay } from '@libs/app-root-client-ts/wall-offline-play';
import { technicalKey } from '@libs/product-identity-shared-ts/technical-names';
import {
  APP_SUB_CLIENTS,
  onAppGamePluginsLoaded,
  preloadNavigation,
} from '@libs/runtime-client-ts/app-sub-clients';
import { monotonicClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import {
  AfterReveal,
  useBrowserOpening,
} from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';

const POST_REVEAL_IDLE_MS = 60_000;

export type BrowserHttpTransport = {
  readonly fetch: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
};

export type FullBrowserAppProps = {
  readonly http: BrowserHttpTransport;
  readonly createRoom: () => ReturnType<
    typeof import('@libs/spaces-client-ts/wall-room-transport').wallSpaceRoomTransport
  >;
  readonly onDisposeAgent: () => void;
};

const appSubs = deferredModule(() =>
  import('@libs/runtime-shared-ts/app-subs-boot').then((loaded) => {
    document.dispatchEvent(new Event('product-ready'));
    return loaded;
  })
);

onAppGamePluginsLoaded(() => {
  void appSubs.peek()?.loadBootGamePlugins();
});

type RuntimeInstance = {
  readonly env: ReturnType<typeof wallClientEnv>;
  readonly client: ReturnType<typeof createClient>;
};

const runtimeHolder: { current?: RuntimeInstance } = {};

function getOrCreateRuntime(
  http: BrowserHttpTransport,
  createRoom: FullBrowserAppProps['createRoom']
): RuntimeInstance {
  if (runtimeHolder.current !== undefined) return runtimeHolder.current;
  const offline = wallOfflineNetworkController();
  const env = wallClientEnv({
    http,
    room: createRoom(),
    offline,
  });
  const client = createClient(env, {
    subs: APP_SUB_CLIENTS,
    loadApp: () => appSubs.load().then((loaded) => loaded.APP),
    poolGlobalKey: `__${technicalKey('sync_engine_pool', '_')}__`,
    offlineController: offline,
  });
  const instance = { env, client };
  runtimeHolder.current = instance;
  return instance;
}

export function FullBrowserApp(props: FullBrowserAppProps): JSX.Element {
  const { env, client } = getOrCreateRuntime(props.http, props.createRoom);
  const opening = useBrowserOpening();
  const offline = wallOfflineNetworkController();
  const [obsTrigger, setObsTrigger] = createSignal<{
    readonly start: () => void;
  } | null>(null);
  prepareOfflinePlay(opening, offline, env.network, wallTimers);
  bootBrowserObservability({
    monotonicNow: monotonicClock.now,
    env,
    offline,
    timeOriginMs: performance.timeOrigin,
    startWhen: (start) => setObsTrigger({ start }),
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
  return (
    <>
      <AfterReveal
        timers={wallTimers}
        delayMs={POST_REVEAL_IDLE_MS}
        onDue={() => {
          preloadNavigation();
        }}
      />
      <AfterReveal
        timers={wallTimers}
        delayMs={POST_REVEAL_IDLE_MS}
        immediateEvent="app:prefetch-now"
        onDue={() => {
          env.audio.prepareForInteraction?.();
        }}
      />
      <Show when={obsTrigger()} keyed>
        {(trigger) => (
          <AfterReveal
            timers={wallTimers}
            delayMs={POST_REVEAL_IDLE_MS}
            immediateEvent="app:prefetch-now"
            onDue={trigger.start}
          />
        )}
      </Show>
      <client.App />
    </>
  );
}
