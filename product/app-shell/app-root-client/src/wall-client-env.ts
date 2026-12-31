import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
// @io-wall-ok random network platform timers

import { deferredModule } from '@platform/async-shared/deferred';
import { maybeMissing } from '@platform/browser-client/maybe-missing';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import {
  monotonicClock,
  wallClock,
  wallTimers,
} from '@platform/clock-shared/wall';
import {
  wallWebAppLifecycle,
  wallWebClipboard,
  wallWebHaptics,
  wallWebNetworkStatePort,
  wallWebShareLink,
  wallWebWindowFocus,
} from '@platform/device-client/wall-web-device';
import {
  createHealthOriginAvailability,
  type OriginAvailability,
} from '@platform/http-client-shared/origin-availability';
import { createOriginAwareFetch } from '@platform/http-client-shared/origin-aware-fetch';
import type { HttpClient, HttpFetch } from '@platform/http-client-shared/types';
import { KvImplWeb } from '@platform/kv-web-client/impl-kv-web';
import { createLogger } from '@platform/logger-shared/logger';
import { lazyObjectStore } from '@platform/object-store-shared/lazy-object-store';
import { measureApiRequests } from '@platform/observability-client/experience-requests';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { createLazyWebSocketPubSub } from '@platform/pubsub-websocket-shared/lazy-websocket-pubsub';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { createWebSecureStorage } from '@platform/secure-storage-web-client/impl-web';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import { oauthClientCallbackUrl } from '@platform/sign-in-inhouse-shared/oauth-client-callback-url';
import type { PasskeyDevice } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { createLazyWebAudioPlaybackPort } from '@platform/sounds-shared/lazy-web-audio-playback-port';
import type { AudioPlaybackPort } from '@platform/sounds-shared/ports';
import type { WebAudioPlaybackOptions } from '@platform/sounds-shared/web-audio-playback-port';
import type {
  AnimationFramePort,
  ClientEnv,
  CreateRoomTransport,
  GeolocationPort,
} from '@product/app-env-client/client-env';
import { createNoopDevMenuPort } from '@product/app-env-client/client-env';
import type { ClientPubSubArgs } from '@product/app-env-client/create-client-pubsub';
import { OPFS_WIPE_CHANNEL } from '@product/app-env-client/opfs-wipe-channel';
import { getServerBaseUrl } from '@product/app-root-shared/api-url';
import {
  createAppBearerTokenStore,
  createSecureStoreAuthClientStorage,
} from '@product/app-root-shared/auth-client-storage';
import { getMainSqliteDbName } from '@product/app-root-shared/main-sqlite-db-name';
import { openAppAt } from '@product/app-root-shared/reload-app';
import { createSyncLeasePort } from '@product/app-root-shared/sync-owner-lock';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { assembleClientEnv } from './assemble-client-env';
import { createTimerAnimationFramePort } from './in-memory-client-ports';
import { clearLocalDatabaseReady } from './local-db-boot-marker';
import type { OfflineNetworkController } from './offline-network-controller';
import { offlineNetworkError } from './offline-network-http';
import { onDeviceReturn } from './on-device-return';
import { holdRequestsUntil } from './server-contact';
import { webDevicePorts } from './test-device-ports';
import { afterNextPaint } from './turn-gap';
import {
  createWallOpenAuthSession,
  type OpenAuthSession,
} from './wall-open-auth-session';
import { wallSessionIdentity } from './wall-session-identity';
import { createWallTracedHttp, wallCreateId } from './wall-startup';

const OBJECT_STORE_BASE_DIR = 'object-store';
const PROVEN_BY_USE_WITHIN_MS = 5_000;

const BROWSER_OBJECT_STORE = deferredModule(
  () => import('@platform/object-store-opfs-client/wall-browser-fs')
);
const WEB_AUDIO_PLAYBACK_PORT = deferredModule(
  () => import('@platform/sounds-shared/web-audio-playback-port')
);
const CLIENT_PUBSUB = deferredModule(
  () => import('@product/app-env-client/create-client-pubsub')
);
const WEBSOCKET_PUBSUB = deferredModule(
  () => import('@platform/pubsub-websocket-shared/create-websocket-pubsub')
);
const WEBSOCKET_SOCKET = deferredModule(
  () => import('@platform/pubsub-websocket-shared/socket')
);
const OPEN_MAIN_SQL_CLIENT = deferredModule(
  () => import('@product/app-env-client/open-main-sql-client')
);
const WEB_SQL_CLIENT = deferredModule(
  () => import('@platform/sql-client-sqlite-web-client/web-sql-client')
);
const CLEAR_WEB_CLIENT_STATE = deferredModule(
  () => import('@platform/browser-client/clear-web-client-state')
);
const RECOVER_IN_PROCESS = deferredModule(
  () => import('@platform/sql-client-sqlite-web-client/recover-in-process')
);
const WEB_PUSH = deferredModule(
  () => import('@platform/device-client/wall-web-push')
);

const WEB_PASSKEY_DEVICE = deferredModule(
  () => import('@platform/sign-in-inhouse-client/web-passkey-device')
);

function wallPasskeyDevice(args: WallClientEnvArgs): PasskeyDevice | undefined {
  const reachable =
    args.platform === undefined &&
    globalThis.isSecureContext &&
    maybeMissing(globalThis.PublicKeyCredential) !== undefined;
  if (!reachable) return undefined;
  const load = () =>
    WEB_PASSKEY_DEVICE.load().then((web) => web.WEB_PASSKEY_DEVICE);
  return {
    create: async (options) => (await load()).create(options),
    get: async (options) => (await load()).get(options),
  };
}

function pageHasBeenActivated(): boolean {
  return (
    !('userActivation' in navigator) || navigator.userActivation.hasBeenActive
  );
}

export function wallWebAudioPort(
  fetch: WebAudioPlaybackOptions['fetch'],
  frame: Pick<
    AnimationFramePort,
    'request' | 'beforePostPaint'
  > = wallWebAnimationFramePort()
): AudioPlaybackPort {
  return createLazyWebAudioPlaybackPort({
    canPlayCues: pageHasBeenActivated,
    afterLoad: () => afterNextPaint(wallTimers, frame),
    loadPort: () =>
      WEB_AUDIO_PLAYBACK_PORT.load().then((mod) =>
        mod.createWebAudioPlaybackPort({
          fetch,
          now: wallClock.now,
          maxEffectVoices: 6,
          shown: () => !webPageLifecycle().isHidden(),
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

function wallWebAnimationFramePort(): AnimationFramePort {
  const fallback = createTimerAnimationFramePort(wallClock, wallTimers);
  const beforePostPaintListeners = new Set<() => void>();
  return {
    monotonicNow: monotonicClock.now,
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
    beforePostPaint: () => {
      for (const run of beforePostPaintListeners) run();
    },
    onBeforePostPaint: (run) => {
      beforePostPaintListeners.add(run);
      return () => {
        beforePostPaintListeners.delete(run);
      };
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
  readonly frame?: AnimationFramePort | undefined;
  readonly serverAllowed?: Promise<void> | undefined;
};

function measuredApiFetch(args: WallClientEnvArgs, serverUrl: string) {
  const measured = measureApiRequests(createWallTracedHttp(args.http).fetch, {
    apiOrigin: new URL(serverUrl).origin,
    online: () => !args.offline.isOffline() && navigator.onLine,
  });
  return holdRequestsUntil(args.serverAllowed, measured);
}

function createWallPubSub(
  options: ClientPubSubArgs,
  serverUrl: string
): PubSub | null {
  if (options.url.length === 0) return null;
  return createLazyWebSocketPubSub(
    () =>
      Promise.all([
        CLIENT_PUBSUB.load(),
        WEBSOCKET_PUBSUB.load(),
        WEBSOCKET_SOCKET.load(),
      ]).then(([clientPubSub, wsPubSub, wsSocket]) =>
        wsPubSub.createWebSocketPubSub({
          ...options,
          url: clientPubSub.pubsubSocketUrl(options.url, serverUrl),
          openSocket: (url, handlers) =>
            wsSocket.platformSocket(WebSocket)(url, handlers),
        })
      ),
    options
  );
}

function provingReach(
  pubsub: PubSub | null,
  availability: OriginAvailability
): PubSub | null {
  pubsub?.onStatus((status) => {
    if (status === 'connected') availability.noteSuccess();
  });
  return pubsub;
}

function wallOpenAuthSession(args: WallClientEnvArgs) {
  return (authorizationUrl: string, callbackUrl: string) => {
    if (args.offline.isOffline()) return Promise.reject(offlineNetworkError());
    const open =
      args.platform?.openAuthSession ?? createWallOpenAuthSession(wallTimers);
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
    ...(platform === undefined && { windowFocus: wallWebWindowFocus() }),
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
    | typeof import('@platform/sql-client-sqlite-web-client/web-sql-client').createWebSqlClient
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
      passkeyDevice: wallPasskeyDevice(args),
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

async function loadBrowserObjectStore() {
  const { createBrowserObjectStore } = await BROWSER_OBJECT_STORE.load();
  return createBrowserObjectStore({ baseDir: OBJECT_STORE_BASE_DIR });
}

function wallSyncLeasePort() {
  return createSyncLeasePort({
    locks: webTabLocks(),
    page: webPageLifecycle(),
    timers: wallTimers,
  });
}

function wallOriginAvailability(
  args: WallClientEnvArgs,
  serverUrl: string,
  send: HttpFetch,
  lifecycle: Parameters<typeof onDeviceReturn>[0]
) {
  return createHealthOriginAvailability({
    healthUrl: apiHealthUrl(serverUrl),
    fetch: send,
    timers: wallTimers,
    clock: wallClock,
    onDeviceReturn: onDeviceReturn(lifecycle),
    provenByUseWithinMs: PROVEN_BY_USE_WITHIN_MS,
    ...(args.serverAllowed === undefined
      ? {}
      : { startAfter: args.serverAllowed }),
  });
}

function webPush(args: WallClientEnvArgs): Pick<ClientEnv, 'push'> {
  if (args.platform !== undefined) return {};
  return {
    push: () => WEB_PUSH.load().then((web) => web.wallWebPush(wallTimers)),
  };
}

export function wallClientEnv(args: WallClientEnvArgs): ClientEnv {
  const serverUrl = args.serverUrl ?? getServerBaseUrl();
  const innerFetch = measuredApiFetch(args, serverUrl);
  const platform = wallPlatformSurface(args);
  const availability = wallOriginAvailability(
    args,
    serverUrl,
    innerFetch,
    platform.lifecycle
  );
  const server = createOriginAwareFetch({ fetch: innerFetch, availability });
  const pubsubLogger = createLogger({ name: 'pubsub', now: wallClock.now });
  const kv = new KvImplWeb('', deviceStorageArea, webPageLifecycle());
  const geolocation = wallWebGeolocationPort();
  const frame = args.frame ?? wallWebAnimationFramePort();
  const origin = (): string => readBrowserOrigin() ?? serverUrl;
  return assembleClientEnv({
    ...platform,
    ...webDevicePorts({
      audio: wallWebAudioPort(innerFetch, frame),
      kv,
      clipboard: wallWebClipboard(),
      haptics: platform.haptics,
      webShareLink:
        platform.shareLink === undefined ? wallWebShareLink(origin) : undefined,
    }),
    clock: wallClock,
    timers: wallTimers,
    frame,
    createId: wallCreateId,
    random: () => Math.random(),
    seed: mintWallSeed(),
    server,
    events: createInMemoryPubSub({ logger: pubsubLogger }),
    createPubSub: (options) =>
      provingReach(createWallPubSub(options, serverUrl), availability),
    openSqlClient: (openArgs) =>
      openWallSqlClient(args.platform, openArgs?.userId),
    syncLease: wallSyncLeasePort(),
    sessionIdentity: wallSessionIdentity(args.platform?.secureStorage),
    kv,
    room: args.room,
    devMenu: createNoopDevMenuPort(),
    objectStore: args.objectStore ?? lazyObjectStore(loadBrowserObjectStore),
    serverUrl,
    origin,
    hardReload: openAppAt,
    resetLocalStorage: (returnTo) =>
      resetWallLocalStorage(args.platform?.resetLocalSql, returnTo),
    ...(geolocation === undefined ? {} : { geolocation }),
    ...webPush(args),
    createAuthClient: wallAuthClientFactory(
      args,
      serverUrl,
      platform.secureStorage
    ),
    originAvailability: availability,
    resolveDatabaseName: ({ userId }) => getMainSqliteDbName(userId),
  });
}
