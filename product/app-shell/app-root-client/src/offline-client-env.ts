import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { requestHref } from '@platform/http-client-shared/origin-href';
import { createLogger } from '@platform/logger-shared/logger';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { ClientPubSubArgs } from '@product/app-env-client/create-client-pubsub';
import type { Doorbells } from '@product/app-module-shared/doorbell';
import type { ServerHttp } from '@product/app-module-shared/sync';
import { withNetworkState } from '@product/app-root-shared/app-sync-lifecycle';
import { createDoorbells } from './doorbells';
import { createOfflineAuthClient } from './offline-auth-client';
import { createOfflineAudioPlayback } from './offline-network-audio';
import {
  createOfflineNetworkController,
  type OfflineNetworkController,
} from './offline-network-controller';
import { createOfflineHttp, offlineNetworkError } from './offline-network-http';
import {
  createOfflinePubSub,
  createOfflineRoomTransport,
} from './offline-network-realtime';
import {
  createOfflineNetworkState,
  createOfflineOriginAvailability,
} from './offline-network-state';
import {
  originAvailabilityFor,
  setOriginAvailability,
} from './origin-availability-for-env';
import {
  createDemandedOrigin,
  createDemandingHttp,
  createDemandingLinks,
  createFirstContact,
} from './server-demand-ports';

const CALLBACK_CONNECT_WAIT_MS = 15_000;

export type OfflineClientEnv = {
  readonly env: ClientEnv;
  readonly offline: OfflineNetworkController;
};

function serverWithinReach(
  source: ClientEnv,
  offline: OfflineNetworkController,
  availability: ReturnType<typeof originAvailabilityFor>
): ServerHttp {
  return createOfflineHttp(
    offline,
    createDeadlineFetch({
      fetch: source.server,
      timers: source.timers,
      onTimeout: (input) => {
        if (availability.matchesOrigin(requestHref(input)))
          availability.noteNetworkFailure();
      },
    })
  );
}

export function createOfflineClientEnv(
  source: ClientEnv,
  controller?: OfflineNetworkController
): OfflineClientEnv {
  const offline =
    controller ??
    createOfflineNetworkController(
      source.kv,
      createLogger({ name: 'offline-network', now: source.clock.now })
    );
  let auth: AuthClientPort | null = null;
  let events: ClientEnv['events'] | null = null;
  const serverDemand = source.serverDemand ?? createServerDemand();
  const availability = originAvailabilityFor(source);
  const server = createDemandingHttp(
    serverDemand,
    serverWithinReach(source, offline, availability)
  );
  const network = createOfflineNetworkState(offline, source.network);
  const lifecycle = withNetworkState(source.lifecycle, network);
  const env: ClientEnv = {
    ...source,
    ...createDemandingLinks(serverDemand, source),
    server,
    serverDemand,
    get events() {
      return (events ??= createOfflinePubSub(offline, () => source.events));
    },
    createPubSub: (args) => configuredOfflinePubSub(source, offline, args),
    doorbells: doorbellsOf(source, offline, server),
    room: (args) =>
      createOfflineRoomTransport(
        offline,
        () => source.room(args),
        serverDemand
      ),
    network,
    lifecycle,
    audio: createOfflineAudioPlayback(offline, source.audio),
    createAuthClient: () =>
      (auth ??= createOfflineAuthClient(
        offline,
        source.createAuthClient(server),
        createFirstContact(serverDemand, availability, source),
        () => waitForServer(source)
      )),
    openExternalUrl: async (url) => {
      if (offline.isOffline()) throw offlineNetworkError();
      await source.openExternalUrl(url);
    },
  };
  setOriginAvailability(
    env,
    createOfflineOriginAvailability(
      offline,
      createDemandedOrigin(serverDemand, availability)
    )
  );
  return { env, offline };
}

function doorbellsOf(
  source: ClientEnv,
  offline: OfflineNetworkController,
  server: ServerHttp
): Doorbells {
  const logger = createLogger({ name: 'doorbell', now: source.clock.now });
  return createDoorbells({
    connect: (url) =>
      configuredOfflinePubSub(source, offline, {
        url,
        credentials: async () => ({}),
        timers: source.timers,
        random: source.random,
        logger,
      }),
    send: (url, init) => server(new URL(url, source.serverUrl), init),
  });
}

function configuredOfflinePubSub(
  source: ClientEnv,
  offline: OfflineNetworkController,
  args: ClientPubSubArgs
) {
  const open = () => source.createPubSub(args);
  if (offline.isOffline()) {
    return args.url.length === 0 ? null : createOfflinePubSub(offline, open);
  }
  const initial = open();
  return initial === null ? null : createOfflinePubSub(offline, open, initial);
}

async function waitForServer(source: ClientEnv): Promise<void> {
  const abort = new AbortController();
  const timer = source.timers.setTimeout(
    () => abort.abort(),
    CALLBACK_CONNECT_WAIT_MS
  );
  try {
    await originAvailabilityFor(source).waitUntilAvailable(abort.signal);
  } finally {
    source.timers.clearTimeout(timer);
  }
}
