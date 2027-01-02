// @io-wall-ok clock

import { browserSyncFetch } from '@platform/browser-client/sync-post';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { monotonicClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { installBrowserActors } from '@product/app-actors-client/actor-host';
import type { AnimationFramePort } from '@product/app-env-client/client-env';
import { preloadAfterTap } from '@product/app-root-client/after-first-screen-idle';
import { bootBrowserObservability } from '@product/app-root-client/boot-browser-observability';
import {
  createClient,
  deferredModule,
} from '@product/app-root-client/create-client';
import { keptScroll } from '@product/app-root-client/kept-scroll';
import {
  stageFullRuntime,
  yieldMacrotask,
} from '@product/app-root-client/turn-gap';
import { wallClientEnv } from '@product/app-root-client/wall-client-env';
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
import {
  AfterReveal,
  useBrowserOpening,
} from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';
import { LiveUpdates } from './live-updates';

const POST_REVEAL_IDLE_MS = 60_000;
const OBSERVABILITY_BOOT_IDLE_MS = 2_000;

export type BrowserHttpTransport = {
  readonly fetch: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
};

export type FullBrowserAppProps = {
  readonly http: BrowserHttpTransport;
  readonly onDisposeAgent: () => void;
};

keptScroll.restore();

const appSubs = deferredModule(() =>
  import('@product/app-shell-shared/app-subs-boot').then((loaded) => {
    document.dispatchEvent(new Event('product-ready'));
    return loaded;
  })
);

export async function loadAppAhead(): Promise<void> {
  await appSubs.load();
  await yieldMacrotask();
}

onAppGamePluginsLoaded(() => {
  void appSubs.peek()?.loadBootGamePlugins();
});

type RuntimeInstance = {
  readonly env: ReturnType<typeof wallClientEnv>;
  readonly client: ReturnType<typeof createClient>;
};

const runtimeHolder: {
  current?: RuntimeInstance;
  preparing?: Promise<void>;
} = {};

export function prepareFullBrowserRuntime(
  http: BrowserHttpTransport,
  frame?: AnimationFramePort | undefined,
  serverAllowed?: Promise<void> | undefined
): Promise<void> {
  if (runtimeHolder.current !== undefined) return Promise.resolve();
  return (runtimeHolder.preparing ??= startRuntime(
    http,
    frame,
    serverAllowed
  ).finally(() => {
    delete runtimeHolder.preparing;
  }));
}

async function startRuntime(
  http: BrowserHttpTransport,
  frame?: AnimationFramePort,
  serverAllowed?: Promise<void>
) {
  let offline: ReturnType<typeof wallOfflineNetworkController> | undefined;
  const sync = browserSyncFetch(http.fetch);
  const staged = await stageFullRuntime({
    createEnv: () => {
      const created = wallOfflineNetworkController();
      offline = created;
      return wallClientEnv({
        http: sync,
        room: wallSpaceRoomTransport(http.fetch),
        offline: created,
        ...(frame === undefined ? {} : { frame }),
        ...(serverAllowed === undefined ? {} : { serverAllowed }),
      });
    },
    createClient: (env) => {
      if (offline === undefined) {
        throw new Error(
          'full browser runtime built a client before its offline port'
        );
      }
      const actors = installBrowserActors(
        wallTimers,
        monotonicClock,
        env.frame
      );
      const dispose = () => {
        sync.dispose();
        actors.dispose();
      };
      try {
        sync.warm();
        const client = createClient(env, {
          subs: APP_SUB_CLIENTS,
          loadApp: () => appSubs.load().then((loaded) => loaded.APP),
          releasedAnswers: appReleasedAnswers,
          poolGlobalKey: `__${technicalKey('sync_engine_pool', '_')}__`,
          offlineController: offline,
        });
        if (import.meta.hot) import.meta.hot.dispose(dispose);
        return client;
      } catch (error) {
        dispose();
        throw error;
      }
    },
  });
  runtimeHolder.current = { env: staged.env, client: staged.client };
}

function preparedRuntime(): RuntimeInstance {
  const ready = runtimeHolder.current;
  if (ready === undefined) {
    throw new Error('full browser runtime was painted before it was prepared');
  }
  return ready;
}

export function FullBrowserApp(props: FullBrowserAppProps): JSX.Element {
  const { env, client } = preparedRuntime();
  const opening = useBrowserOpening();
  const offline = wallOfflineNetworkController();
  const [obsTrigger, setObsTrigger] = createSignal<{
    readonly start: () => void;
  } | null>(null, { ownedWrite: true });
  prepareOfflinePlay(opening, offline, env.network, wallTimers);
  bootBrowserObservability({
    monotonicNow: monotonicClock.now,
    env,
    offline,
    timeOriginMs: performance.timeOrigin,
    startWhen: (start) => setObsTrigger({ start }),
  });
  const stopListening = webPageLifecycle().onLeave(() => void client.close());
  let cancelPreload: (() => void) | undefined;
  onCleanup(() => {
    cancelPreload?.();
    stopListening();
    props.onDisposeAgent();
    void client.close();
  });
  return (
    <>
      <AfterReveal
        timers={wallTimers}
        delayMs={POST_REVEAL_IDLE_MS}
        onDue={() => {
          cancelPreload = preloadAfterTap({
            timers: wallTimers,
            frame: env.frame,
            preload: preloadNavigation,
          });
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
      <LiveUpdates lifecycle={env.lifecycle} />
      <Show when={obsTrigger()} keyed>
        {(trigger) => (
          <AfterReveal
            timers={wallTimers}
            delayMs={OBSERVABILITY_BOOT_IDLE_MS}
            immediateEvent="app:prefetch-now"
            onDue={trigger.start}
          />
        )}
      </Show>
      <client.App />
    </>
  );
}
