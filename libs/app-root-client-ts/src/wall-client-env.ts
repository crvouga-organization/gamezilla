// @io-wall-ok random network platform timers

import type {
  AnimationFramePort,
  ClientEnv,
  CreateRoomTransport,
  GeolocationPort,
  MatchedGameRewardPort,
  RewardAdPort,
  RewardOffer,
} from '@libs/app-env-client-ts/client-env';
import { createNoopDevMenuPort } from '@libs/app-env-client-ts/client-env';
import type { ClientPubSubArgs } from '@libs/app-env-client-ts/create-client-pubsub';
import { OPFS_WIPE_CHANNEL } from '@libs/app-env-client-ts/opfs-wipe-channel';
import { getServerBaseUrl } from '@libs/app-root-shared-ts/api-url';
import {
  createAppBearerTokenStore,
  createSecureStoreAuthClientStorage,
} from '@libs/app-root-shared-ts/auth-client-storage';
import { getMainSqliteDbName } from '@libs/app-root-shared-ts/main-sqlite-db-name';
import { openAppAt } from '@libs/app-root-shared-ts/reload-app';
import { wallWebSyncLeasePort } from '@libs/app-root-shared-ts/sync-owner-lock';
import {
  type ClientRequestAuth,
  clientAuthHeaders,
} from '@libs/auth-shared-ts/client-request-auth';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { createInhouseAuthClient } from '@pkgs/auth-inhouse-client-ts/create-inhouse-auth-client';
import { oauthClientCallbackUrl } from '@pkgs/auth-inhouse-shared-ts/oauth-client-callback-url';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import {
  wallWebAppLifecycle,
  wallWebClipboard,
  wallWebHaptics,
  wallWebNetworkStatePort,
  wallWebShareLink,
} from '@pkgs/device-client-ts/wall-web-device';
import { createHealthOriginAvailability } from '@pkgs/http-client-shared-ts/origin-availability';
import { createOriginAwareFetch } from '@pkgs/http-client-shared-ts/origin-aware-fetch';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { KvImplWeb } from '@pkgs/kv-web-client-ts/impl-kv-web';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { createBrowserObjectStore } from '@pkgs/object-store-opfs-client-ts/wall-browser-fs';
import { measureApiRequests } from '@pkgs/observability-root-client-ts/experience-requests';
import { createInMemoryPubSub } from '@pkgs/pubsub-root-shared-ts/in-memory';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { createLazyWebSocketPubSub } from '@pkgs/pubsub-websocket-shared-ts/lazy-websocket-pubsub';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { createWebSecureStorage } from '@pkgs/secure-storage-web-client-ts/impl-web';
import { createLazyWebAudioPlaybackPort } from '@pkgs/sounds-shared-ts/lazy-web-audio-playback-port';
import type { AudioPlaybackPort } from '@pkgs/sounds-shared-ts/ports';
import type { WebAudioPlaybackOptions } from '@pkgs/sounds-shared-ts/web-audio-playback-port';
import { createWebH5RewardAd } from '@pkgs/ui-shell-client-ts/browser-entry';
import { assembleClientEnv } from './assemble-client-env';
import { createTimerAnimationFramePort } from './in-memory-client-ports';
import { clearLocalDatabaseReady } from './local-db-boot-marker';
import type { OfflineNetworkController } from './offline-network-controller';
import { offlineNetworkError } from './offline-network-http';
import { onDeviceReturn } from './on-device-return';
import { webDevicePorts } from './test-device-ports';
import {
  createWallOpenAuthSession,
  type OpenAuthSession,
} from './wall-open-auth-session';
import { wallSessionIdentity } from './wall-session-identity';
import { createWallTracedHttp, wallCreateId } from './wall-startup';

export {
  createWallOfflineHttp,
  refreshStartupModulesOnWall,
  wallCreateId,
  warmLocalDatabase,
  watchStartupStallOnWall,
} from './wall-startup';

const OBJECT_STORE_BASE_DIR = 'object-store';

const WEB_AUDIO_PLAYBACK_PORT = deferredModule(
  () => import('@pkgs/sounds-shared-ts/web-audio-playback-port')
);
const CLIENT_PUBSUB = deferredModule(
  () => import('@libs/app-env-client-ts/create-client-pubsub')
);
const WEBSOCKET_PUBSUB = deferredModule(
  () => import('@pkgs/pubsub-websocket-shared-ts/create-websocket-pubsub')
);
const WEBSOCKET_SOCKET = deferredModule(
  () => import('@pkgs/pubsub-websocket-shared-ts/socket')
);
const OPEN_MAIN_SQL_CLIENT = deferredModule(
  () => import('@libs/app-env-client-ts/open-main-sql-client')
);
const WEB_SQL_CLIENT = deferredModule(
  () => import('@pkgs/sql-client-sqlite-web-client-ts/web-sql-client')
);
const CLEAR_WEB_CLIENT_STATE = deferredModule(
  () => import('@pkgs/browser-client-ts/clear-web-client-state')
);
const RECOVER_IN_PROCESS = deferredModule(
  () => import('@pkgs/sql-client-sqlite-web-client-ts/recover-in-process')
);

function parseRewardOffer(body: unknown): RewardOffer | null {
  if (!body || typeof body !== 'object') return null;
  const ticket: unknown = Reflect.get(body, 'ticket');
  const placement: unknown = Reflect.get(body, 'placement');
  if (typeof ticket !== 'string' || typeof placement !== 'string') return null;
  return { ticket, placement };
}

function createWallMatchedGameReward(
  serverUrl: string,
  http: ClientEnv['server'],
  nativeAd: RewardAdPort | undefined
): MatchedGameRewardPort {
  const webPlayer = createWebH5RewardAd(wallTimers);
  return {
    async startOffer(auth: ClientRequestAuth): Promise<RewardOffer | null> {
      try {
        const platform = nativeAd?.platform ?? 'web';
        const url = new URL(
          '/api/rewards/start?platform=' + platform,
          serverUrl
        ).href;
        const response = await http(url, {
          method: 'POST',
          headers: clientAuthHeaders(auth),
          body: '{}',
        });
        if (!response.ok) return null;
        const body: unknown = await response.json();
        return parseRewardOffer(body);
      } catch {
        return null;
      }
    },
    async playAndClaim(offer, freshAuth): Promise<void> {
      if (nativeAd !== undefined) {
        await nativeAd.play(offer.placement, offer.ticket);
        return;
      }
      await webPlayer.play(offer.placement);
      const auth = await freshAuth();
      if (auth === null) throw new Error('Session changed');
      const response = await http(new URL('/api/rewards/web', serverUrl).href, {
        method: 'POST',
        headers: {
          ...clientAuthHeaders(auth),
          'Content-Type': 'text/plain',
        },
        body: offer.ticket,
      });
      if (!response.ok) throw new Error('Reward unavailable');
    },
  };
}

function pageHasBeenActivated(): boolean {
  return (
    !('userActivation' in navigator) || navigator.userActivation.hasBeenActive
  );
}

export function wallWebAudioPort(
  fetch: WebAudioPlaybackOptions['fetch']
): AudioPlaybackPort {
  return createLazyWebAudioPlaybackPort({
    canPlayCues: pageHasBeenActivated,
    loadPort: () =>
      WEB_AUDIO_PLAYBACK_PORT.load().then((mod) =>
        mod.createWebAudioPlaybackPort({
          fetch,
          now: wallClock.now,
          maxEffectVoices: 6,
        })
      ),
  });
}

function mintWallSeed(): bigint {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let n = 0n;
  for (const b of bytes) {
    n = (n << 8n) | BigInt(b);
  }
  return n === 0n ? 1n : n;
}

function apiHealthUrl(serverUrl: string): string {
  return `${serverUrl.replace(/\/+$/, '')}/api/health`;
}

function readBrowserOrigin(): string | undefined {
  const loc: unknown = globalThis.location;
  if (typeof loc !== 'object' || loc === null || !('origin' in loc)) {
    return undefined;
  }
  const { origin } = loc;
  if (typeof origin !== 'string') return undefined;
  const trimmed = origin.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function wallWebAnimationFramePort(): AnimationFramePort {
  const fallback = createTimerAnimationFramePort(wallClock, wallTimers);
  return {
    synchronizedWithPaint:
      typeof globalThis.requestAnimationFrame === 'function',
    request: (callback) => {
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(callback);
      }
      return fallback.request(callback);
    },
    cancel: (handle) => {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(handle);
      }
      fallback.cancel(handle);
    },
  };
}

function wallWebGeolocationPort(): GeolocationPort | undefined {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return undefined;
  }
  const geo = navigator.geolocation;
  return {
    getCurrentPosition: () =>
      new Promise((resolve, reject) => {
        geo.getCurrentPosition(
          (pos) =>
            resolve({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            }),
          (err) => reject(new Error(err.message))
        );
      }),
  };
}

export type PlatformPorts = Pick<
  ClientEnv,
  | 'network'
  | 'lifecycle'
  | 'haptics'
  | 'secureStorage'
  | 'openExternalUrl'
  | 'shareLink'
  | 'hostedBillingAvailable'
  | 'storeBilling'
> & {
  readonly openAuthSession: OpenAuthSession;
  readonly callbackUrl: string;
  readonly rewardAd?: RewardAdPort;
  readonly createSqlClient?: (
    dbName: string
  ) => Awaited<ReturnType<ClientEnv['openSqlClient']>>;
  readonly resetLocalSql?: () => Promise<void>;
};

export type WallClientEnvArgs = {
  readonly platform?: PlatformPorts;
  readonly serverUrl?: string | undefined;
  readonly offline: OfflineNetworkController;
  readonly http: HttpClient;
  readonly objectStore?: ClientEnv['objectStore'];
  readonly room: CreateRoomTransport;
};

function measuredApiFetch(args: WallClientEnvArgs, serverUrl: string) {
  return measureApiRequests(createWallTracedHttp(args.http).fetch, {
    apiOrigin: new URL(serverUrl).origin,
    online: () => !args.offline.isOffline() && navigator.onLine,
  });
}

function createWallPubSub(
  options: ClientPubSubArgs,
  serverUrl: string
): PubSub | null {
  if (options.url.length === 0) return null;
  return createLazyWebSocketPubSub(() =>
    Promise.all([
      CLIENT_PUBSUB.load(),
      WEBSOCKET_PUBSUB.load(),
      WEBSOCKET_SOCKET.load(),
    ]).then(([clientPubSub, wsPubSub, wsSocket]) =>
      wsPubSub.createWebSocketPubSub({
        ...options,
        url: clientPubSub.pubsubSocketUrl(options.url, serverUrl),
        openSocket: wsSocket.platformSocket(WebSocket),
      })
    )
  );
}

function wallOpenAuthSession(args: WallClientEnvArgs) {
  return (authorizationUrl: string, callbackUrl: string) => {
    if (args.offline.isOffline()) return Promise.reject(offlineNetworkError());
    const open = args.platform?.openAuthSession ?? createWallOpenAuthSession();
    return open(authorizationUrl, callbackUrl);
  };
}

function wallOpenExternalUrl(url: string): Promise<void> {
  window.location.assign(url);
  return Promise.resolve();
}

function wallPlatformSurface(args: WallClientEnvArgs) {
  const platform = args.platform;
  return {
    ...(platform?.shareLink && { shareLink: platform.shareLink }),
    ...(platform?.storeBilling && { storeBilling: platform.storeBilling }),
    hostedBillingAvailable: platform?.hostedBillingAvailable ?? true,
    secureStorage:
      platform?.secureStorage ??
      createSecureStorageStore(createWebSecureStorage()),
    network: platform?.network ?? wallWebNetworkStatePort(),
    lifecycle: platform?.lifecycle ?? wallWebAppLifecycle(),
    haptics: platform?.haptics ?? wallWebHaptics(),
    openExternalUrl: platform?.openExternalUrl ?? wallOpenExternalUrl,
  };
}

async function openWallSqlClient(
  platform: PlatformPorts | undefined,
  userId: string | undefined
) {
  const { openMainSqlClient } = await OPEN_MAIN_SQL_CLIENT.load();
  const createSqlClient = platform?.createSqlClient;
  let webSqlFactory:
    | typeof import('@pkgs/sql-client-sqlite-web-client-ts/web-sql-client').createWebSqlClient
    | undefined;
  if (createSqlClient === undefined && platform !== undefined) {
    ({ createWebSqlClient: webSqlFactory } = await WEB_SQL_CLIENT.load());
  }
  const customFactory =
    createSqlClient !== undefined
      ? (dbName: string) => createSqlClient(dbName)
      : webSqlFactory !== undefined
        ? (
            dbName: string,
            opts: Omit<
              Parameters<typeof webSqlFactory>[1],
              'forceLeaderElection'
            >
          ) => webSqlFactory(dbName, { ...opts, forceLeaderElection: true })
        : undefined;
  return openMainSqlClient(
    userId ?? 'pending',
    wallTimers,
    createLogger({ name: 'sqlite-web', now: wallClock.now }),
    customFactory
  );
}

function wallAuthClientFactory(
  args: WallClientEnvArgs,
  serverUrl: string,
  secureStorage: ClientEnv['secureStorage']
): ClientEnv['createAuthClient'] {
  const openAuthSession = wallOpenAuthSession(args);
  const callbackUrl =
    args.platform?.callbackUrl ??
    oauthClientCallbackUrl(
      readBrowserOrigin(),
      PRODUCT.external.deepLinkScheme
    );
  return (http) =>
    createInhouseAuthClient({
      baseURL: serverUrl,
      clock: wallClock,
      timers: wallTimers,
      fetch: http,
      bearerStore: createAppBearerTokenStore(
        createSecureStoreAuthClientStorage(secureStorage)
      ),
      openAuthSession,
      callbackUrl,
    });
}

async function resetWallLocalStorage(
  resetLocalSql?: () => Promise<void>,
  returnTo?: string
): Promise<void> {
  clearLocalDatabaseReady();
  await resetLocalSql?.().catch(() => undefined);
  if (typeof window !== 'undefined') {
    const { clearWebClientPersistentState } =
      await CLEAR_WEB_CLIENT_STATE.load();
    await clearWebClientPersistentState();
  }
  const { runWebOpfsRecoveryAndReload } = await RECOVER_IN_PROCESS.load();
  await runWebOpfsRecoveryAndReload({
    timers: wallTimers,
    logger: createLogger({ name: 'local-storage-reset', now: wallClock.now }),
    wipeChannel: OPFS_WIPE_CHANNEL,
    ...(returnTo === undefined ? {} : { returnTo }),
  });
}

function wallConnection(args: WallClientEnvArgs) {
  const serverUrl = args.serverUrl ?? getServerBaseUrl();
  const innerFetch = measuredApiFetch(args, serverUrl);
  const platform = wallPlatformSurface(args);
  const availability = createHealthOriginAvailability({
    healthUrl: apiHealthUrl(serverUrl),
    fetch: innerFetch,
    timers: wallTimers,
    clock: wallClock,
    onDeviceReturn: onDeviceReturn(platform.lifecycle),
  });
  const server = createOriginAwareFetch({ fetch: innerFetch, availability });
  return { serverUrl, innerFetch, platform, availability, server };
}
export function wallClientEnv(args: WallClientEnvArgs): ClientEnv {
  const { serverUrl, innerFetch, platform, availability, server } =
    wallConnection(args);
  const pubsubLogger = createLogger({ name: 'pubsub', now: wallClock.now });
  const kv = new KvImplWeb();
  const geolocation = wallWebGeolocationPort();
  const origin = (): string => readBrowserOrigin() ?? serverUrl;
  return assembleClientEnv({
    ...platform,
    ...webDevicePorts({
      audio: wallWebAudioPort(innerFetch),
      kv,
      clipboard: wallWebClipboard(),
      haptics: platform.haptics,
      webShareLink:
        platform.shareLink === undefined ? wallWebShareLink(origin) : undefined,
    }),
    clock: wallClock,
    timers: wallTimers,
    frame: wallWebAnimationFramePort(),
    createId: wallCreateId,
    random: () => Math.random(),
    seed: mintWallSeed(),
    server,
    events: createInMemoryPubSub({ logger: pubsubLogger }),
    createPubSub: (options) => createWallPubSub(options, serverUrl),
    openSqlClient: (openArgs) =>
      openWallSqlClient(args.platform, openArgs?.userId),
    syncLease: wallWebSyncLeasePort(),
    sessionIdentity: wallSessionIdentity(args.platform?.secureStorage),
    kv,
    room: args.room,
    devMenu: createNoopDevMenuPort(),
    objectStore:
      args.objectStore ??
      createBrowserObjectStore({ baseDir: OBJECT_STORE_BASE_DIR }),
    serverUrl,
    origin,
    hardReload: openAppAt,
    resetLocalStorage: (returnTo) =>
      resetWallLocalStorage(args.platform?.resetLocalSql, returnTo),
    ...(geolocation === undefined ? {} : { geolocation }),
    createAuthClient: wallAuthClientFactory(
      args,
      serverUrl,
      platform.secureStorage
    ),
    originAvailability: availability,
    matchedGameReward: createWallMatchedGameReward(
      serverUrl,
      server,
      args.platform?.rewardAd
    ),
    resolveDatabaseName: ({ userId }) => getMainSqliteDbName(userId),
  });
}
