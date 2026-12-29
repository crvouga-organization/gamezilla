import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { requestHref } from '@platform/http-client-shared/origin-href';
import { createLogger } from '@platform/logger-shared/logger';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { ClientPubSubArgs } from '@product/app-env-client/create-client-pubsub';
import { withNetworkState } from '@product/app-root-shared/app-sync-lifecycle';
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
  type DeviceNetwork,
} from './offline-network-realtime';
import {
  createOfflineNetworkState,
  createOfflineOriginAvailability,
} from './offline-network-state';
import {
  originAvailabilityFor,
  setOriginAvailability,
} from './origin-availability-for-env';

const CALLBACK_CONNECT_WAIT_MS = 15_000;

export type OfflineClientEnv = {
  readonly env: ClientEnv;
  readonly offline: OfflineNetworkController;
};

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
  const availability = originAvailabilityFor(source);
  const server = createOfflineHttp(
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
  const network = createOfflineNetworkState(offline, source.network);
  const lifecycle = withNetworkState(source.lifecycle, network);
  const env: ClientEnv = {
    ...source,
    server,
    get events() {
      return (events ??= createOfflinePubSub(offline, () => source.events));
    },
    createPubSub: (args) =>
      configuredOfflinePubSub(source, offline, args, lifecycle),
    room: (args) =>
      createOfflineRoomTransport(offline, () => source.room(args), lifecycle),
    network,
    lifecycle,
    audio: createOfflineAudioPlayback(offline, source.audio),
    createAuthClient: () =>
      (auth ??= createOfflineAuthClient(
        offline,
        source.createAuthClient(server),
        () => originAvailabilityFor(source).getSnapshot().phase === 'available',
        () => waitForServer(source)
      )),
    openExternalUrl: async (url) => {
      if (offline.isOffline()) throw offlineNetworkError();
      await source.openExternalUrl(url);
    },
  };
  setOriginAvailability(
    env,
    createOfflineOriginAvailability(offline, originAvailabilityFor(source))
  );
  return { env, offline };
}

function configuredOfflinePubSub(
  source: ClientEnv,
  offline: OfflineNetworkController,
  args: ClientPubSubArgs,
  device: DeviceNetwork
) {
  const open = () => source.createPubSub(args);
  if (offline.isOffline()) {
    return args.url.length === 0
      ? null
      : createOfflinePubSub(offline, open, { device });
  }
  const initial = open();
  return initial === null
    ? null
    : createOfflinePubSub(offline, open, { initial, device });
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
