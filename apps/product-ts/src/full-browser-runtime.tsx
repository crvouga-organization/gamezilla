// @io-wall-ok clock

import type { AnimationFramePort } from '@libs/app-env-client-ts/client-env';
import { bootBrowserObservability } from '@libs/app-root-client-ts/boot-browser-observability';
import {
  createClient,
  deferredModule,
} from '@libs/app-root-client-ts/create-client';
import { stageFullRuntime } from '@libs/app-root-client-ts/turn-gap';
import { wallClientEnv } from '@libs/app-root-client-ts/wall-client-env';
import { wallOfflineNetworkController } from '@libs/app-root-client-ts/wall-offline-network';
import { prepareOfflinePlay } from '@libs/app-root-client-ts/wall-offline-play';
import { technicalKey } from '@libs/product-identity-shared-ts/technical-names';
import {
  APP_SUB_CLIENTS,
  onAppGamePluginsLoaded,
  preloadNavigation,
} from '@libs/runtime-client-ts/app-sub-clients';
import { wallSpaceRoomTransport } from '@libs/spaces-client-ts/wall-room-transport';
import { webPageLifecycle } from '@pkgs/browser-client-ts/web-page-lifecycle';
import { monotonicClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import {
  AfterReveal,
  ApplicationRewards,
  useBrowserOpening,
} from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';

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

export async function prepareFullBrowserRuntime(
  http: BrowserHttpTransport,
  frame?: AnimationFramePort | undefined
): Promise<void> {
  if (runtimeHolder.current !== undefined) return;
  let offline: ReturnType<typeof wallOfflineNetworkController> | undefined;
  const staged = await stageFullRuntime({
    createEnv: () => {
      const created = wallOfflineNetworkController();
      offline = created;
      return wallClientEnv({
        http,
        room: wallSpaceRoomTransport(http.fetch),
        offline: created,
        ...(frame === undefined ? {} : { frame }),
      });
    },
    createClient: (env) => {
      if (offline === undefined) {
        throw new Error(
          'full browser runtime built a client before its offline port'
        );
      }
      return createClient(env, {
        subs: APP_SUB_CLIENTS,
        loadApp: () => appSubs.load().then((loaded) => loaded.APP),
        poolGlobalKey: `__${technicalKey('sync_engine_pool', '_')}__`,
        offlineController: offline,
      });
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
  onCleanup(() => {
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
            delayMs={OBSERVABILITY_BOOT_IDLE_MS}
            immediateEvent="app:prefetch-now"
            onDue={trigger.start}
          />
        )}
      </Show>
      <ApplicationRewards platform={undefined}>
        <client.App />
      </ApplicationRewards>
    </>
  );
}
