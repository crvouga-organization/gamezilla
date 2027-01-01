// @io-wall-ok dynamic

import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
import {
  createHarnessPage,
  type HarnessPage,
  type PageState,
} from '@platform/clock-shared/simulated-page';
import type { Timers } from '@platform/clock-shared/types';
import {
  createInMemoryNetworkStatePort,
  networkStateNone,
  networkStateWifi,
} from '@platform/device-shared/network-state';
import { createControllableWindowFocus } from '@platform/device-shared/window-focus';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { KvImplWebNamespaced } from '@platform/kv-web-client/impl-kv-web-namespaced';
import { createLogger } from '@platform/logger-shared/logger';
import { createPlacedPubSub } from '@platform/pubsub-contract-harness/placed-pubsub';
import type { createInMemoryBus } from '@platform/pubsub-shared/in-memory';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { createNamespacedWebSecureStorage } from '@platform/secure-storage-web-client/impl-web';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import { passkeysOn } from '@platform/sign-in-inhouse-client/passkey-requests';
import { createPasskeyKeychainEmulator } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import type { PasskeyDevice } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { readTopicPositions } from '@platform/sync-engine-server/topic-positions';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { createSeededCreateId } from '@platform/uuid-shared/seeded-create-id';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import { createSessionIdentityPort } from '@platform/uuid-shared/session-identity';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { ClientPubSubArgs } from '@product/app-env-client/create-client-pubsub';
import { DOORBELL_PATH } from '@product/app-module-shared/doorbell';
import { HARNESS_SERVER_URL } from '@product/app-module-shared/harness-constants';
import type { ServerHttp } from '@product/app-module-shared/sync';
import { assembleClientEnv } from '@product/app-root-client/assemble-client-env';
import { createInMemoryClientPorts } from '@product/app-root-client/in-memory-client-ports';
import {
  createAppBearerTokenStore,
  createSecureStoreAuthClientStorage,
} from '@product/app-root-shared/auth-client-storage';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  setPendingSignupUsername,
  sharePendingSignupUsername,
} from '@product/auth-shared/pending-signup-username';
import type { HarnessAccountReadyDelays } from './account-ready-delay';
import { accountReadyDelayFetch } from './account-ready-delay';
import type { HarnessAppBuilds } from './app-build';
import { appBuildFetch } from './app-build';
import type { HarnessBillingProviders } from './billing';
import type { HarnessBrowser } from './browser';
import { createHarnessBrowser } from './browser';
import { clearProductHarnessClientDurable } from './client-durable';
import { harnessClientServerFetch } from './client-server-fetch';
import { harnessClientSql } from './client-sql';
import type { HarnessComposition, HarnessRoomNode } from './composition';
import type { HarnessDeviceDataDelays } from './device-data-delay';
import { HARNESS_WEB_ORIGIN } from './harness-auth-provider';
import { harnessFramePort } from './harness-frame-port';
import type { HarnessIdps } from './idp';
import { harnessBrowserFetch } from './idp';
import type { InProcessPubSub } from './in-process-pubsub';
import type { HarnessLoadBalancer } from './load-balancer';
import type { HarnessNet } from './net';
import { partitionAwarePubSub } from './partition-aware-pubsub';
import { partitionAwareRoomTransport } from './partition-aware-room-transport';
import { HARNESS_ROOM_HOST_ID, runningServerIds } from './server-nodes';
import { fixtureSignupName } from './signup-fixture';
import type { HarnessSql } from './sql-types';
import type { HarnessTeamRules } from './team-rules';

type HarnessWindow = {
  readonly setForeground: (foreground: boolean) => void;
  readonly setFocused: (focused: boolean) => void;
};

export type HarnessClientEnvDeps = {
  readonly inProcessPubSub?: InProcessPubSub;
  readonly session: Session;
  readonly seed: bigint;
  readonly timers: Timers;
  readonly net: HarnessNet;
  readonly serverIds?: () => readonly string[];
  readonly pubSubBus: ReturnType<typeof createInMemoryBus>;
  readonly serverSql: Pick<HarnessSql, 'sqlClient'>;
  readonly roomNode: HarnessRoomNode;
  readonly composition: HarnessComposition;
  readonly loadBalancer: HarnessLoadBalancer;
  readonly idps: HarnessIdps;
  readonly billing: HarnessBillingProviders | null;
  readonly teamRules: HarnessTeamRules;
  readonly appBuilds: HarnessAppBuilds;
  readonly accountReadyDelays: HarnessAccountReadyDelays;
  readonly unusableDeviceData: ReadonlySet<string>;
  readonly deviceDataDelays: HarnessDeviceDataDelays;
};

function hasWebLocalStorage(): boolean {
  return deviceStorageArea.isAvailable();
}

function clientKv(ns: string): ClientEnv['kv'] {
  return hasWebLocalStorage()
    ? new KvImplWebNamespaced(ns)
    : new KvImplInMemory();
}

function clientSecureStorage(ns: string): ClientEnv['secureStorage'] {
  return createSecureStorageStore(
    hasWebLocalStorage()
      ? createNamespacedWebSecureStorage(ns)
      : createInMemorySecureStorage()
  );
}

function clientSessionIdentity(storage: ClientEnv['secureStorage']) {
  return createSessionIdentityPort({
    storage: {
      read: (key) => storage.storage.getItem(key),
      write: (key, value) => storage.write(key, value),
    },
  });
}

function clientServerFetch(deps: HarnessClientEnvDeps, id: string) {
  return accountReadyDelayFetch({
    delays: deps.accountReadyDelays,
    clientId: id,
    timers: deps.timers,
    inner: appBuildFetch(deps.appBuilds, id, deps.loadBalancer.fetchFrom(id)),
  });
}

function hasReachableServer(
  deps: Pick<HarnessClientEnvDeps, 'net' | 'serverIds'>,
  from: string
): boolean {
  return runningServerIds(deps).some((serverId) =>
    deps.net.isReachable(from, serverId)
  );
}

function isDeviceOnline(
  deps: Pick<HarnessClientEnvDeps, 'net' | 'serverIds'>,
  id: string
): boolean {
  if (deps.net.isCrashed(id)) return false;
  return runningServerIds(deps).some(
    (serverId) => !deps.net.isPartitioned(id, serverId)
  );
}

function clientEvents(deps: HarnessClientEnvDeps, id: string) {
  const pubsubLogger = createLogger({
    name: `harness-${id}:pubsub`,
    now: () => deps.session.ports.clock.now(),
  });
  const isReachable = (): boolean =>
    hasReachableServer(deps, id) && hasReachableServer(deps, `${id}:events`);
  const openDoorbell = (): PubSub =>
    partitionAwarePubSub({
      inner: createInMemoryPubSub({
        bus: deps.pubSubBus,
        logger: pubsubLogger,
      }),
      reachable: isReachable,
      subscribeReachability: deps.net.subscribe,
      timers: deps.timers,
    });
  const openEvents = (): PubSub =>
    createPlacedPubSub({
      inner: openDoorbell(),
      timers: deps.timers,
      read: async (topics) =>
        isReachable() && deps.appBuilds.of(id) !== 'outdated'
          ? readTopicPositions(deps.serverSql.sqlClient, topics)
          : null,
    });
  // Before the sync engine supplies credentials, only local events exist.
  let liveEvents =
    deps.inProcessPubSub === undefined
      ? openEvents()
      : createInMemoryPubSub({ logger: pubsubLogger });
  const open = (args: ClientPubSubArgs): PubSub | null => {
    if (args.url.length === 0) return null;
    if (args.url.startsWith(DOORBELL_PATH)) return openDoorbell();
    liveEvents.close();
    liveEvents =
      deps.inProcessPubSub?.open(args, {
        id,
        reachable: isReachable,
        fetch: clientServerFetch(deps, id),
      }) ?? openEvents();
    return liveEvents;
  };
  return { current: () => liveEvents, open };
}

function clientSqlOpener(
  deps: HarnessClientEnvDeps,
  id: string,
  handles: Map<string, HarnessSql>,
  storage: ClientEnv['secureStorage']
): ClientEnv['openSqlClient'] {
  return harnessClientSql({
    id,
    handles,
    clock: deps.session.ports.clock,
    seed: deps.seed,
    storage,
    throughWorker: (database) => deps.deviceDataDelays.clientOf(id, database),
    unusable: () => deps.unusableDeviceData.has(id),
  });
}

function clientNetwork(deps: HarnessClientEnvDeps, id: string) {
  const rawServer = clientServerFetch(deps, id);
  const server = harnessClientServerFetch({
    serverUrl: HARNESS_SERVER_URL,
    fetch: rawServer,
    clock: deps.session.ports.clock,
    timers: deps.timers,
  });
  const browserFetch = harnessBrowserFetch({
    idps: deps.idps,
    billing: deps.billing,
    net: deps.net,
    from: id,
    server: rawServer,
  });
  return { server, browserFetch };
}

function clientRoomTransport(
  deps: HarnessClientEnvDeps,
  id: string
): ClientEnv['room'] {
  return (roomArgs) =>
    partitionAwareRoomTransport({
      open: () => deps.roomNode.createTransport(roomArgs),
      reachable: () =>
        hasReachableServer(deps, id) &&
        deps.net.isReachable(id, HARNESS_ROOM_HOST_ID),
      subscribeReachability: deps.net.subscribe,
      timers: deps.timers,
    });
}

function createPartitionAwareDeviceSignals(args: {
  readonly session: Session;
  readonly net: HarnessNet;
  readonly serverIds?: () => readonly string[];
  readonly id: string;
}) {
  const isOnline = () => isDeviceOnline(args, args.id);
  const initialOnline = isOnline();
  const network = createInMemoryNetworkStatePort(
    initialOnline ? networkStateWifi() : networkStateNone()
  );
  const lifecycleControl = createControllableLifecycle({
    foreground: true,
    online: initialOnline,
  });
  let lastOnline = initialOnline;
  const unsub = args.net.subscribe(() => {
    const nextOnline = isOnline();
    if (nextOnline === lastOnline) return;
    lastOnline = nextOnline;
    network.emit(nextOnline ? networkStateWifi() : networkStateNone());
    lifecycleControl.setOnline(nextOnline);
  });
  args.session.onDispose(() => {
    unsub();
  });
  const { windowFocus, setFocused } = createControllableWindowFocus();
  return {
    network,
    lifecycle: lifecycleControl.lifecycle,
    windowFocus,
    window: { setForeground: lifecycleControl.setForeground, setFocused },
  };
}

function harnessAuthClientFactory(args: {
  readonly clock: ClientEnv['clock'];
  readonly timers: ClientEnv['timers'];
  readonly secureStorage: ClientEnv['secureStorage'];
  readonly openAuthSession: HarnessBrowser['openAuthSession'];
  readonly passkeyDevice: PasskeyDevice;
}): {
  readonly createAuthClient: ClientEnv['createAuthClient'];
  readonly setPendingUsername: (username: string) => void;
} {
  const usernameOwner = {};
  const byHttp = new WeakMap<ServerHttp, AuthClientPort>();
  return {
    createAuthClient: (http) => {
      const existing = byHttp.get(http);
      if (existing !== undefined) return existing;
      const client = createInhouseAuthClient({
        baseURL: HARNESS_SERVER_URL,
        clock: args.clock,
        timers: args.timers,
        fetch: http,
        bearerStore: createAppBearerTokenStore(
          createSecureStoreAuthClientStorage(args.secureStorage)
        ),
        openAuthSession: args.openAuthSession,
        loadPasskeys: () => Promise.resolve(passkeysOn(args.passkeyDevice)),
        callbackUrl: `${HARNESS_SERVER_URL}/sso-callback`,
      });
      sharePendingSignupUsername(client, usernameOwner);
      byHttp.set(http, client);
      return client;
    },
    setPendingUsername: (username) =>
      setPendingSignupUsername(usernameOwner, username),
  };
}

function harnessDeviceModeration(deps: HarnessClientEnvDeps, id: string) {
  return deps.teamRules.forDevice({
    reachable: () => hasReachableServer(deps, id),
    subscribeReachability: deps.net.subscribe,
  });
}

export type DevicePage = {
  readonly turn: (next: PageState) => void;
  readonly runFreely: () => void;
  readonly setFocused: (focused: boolean) => void;
};

function shownTo(
  page: HarnessPage,
  { setForeground, setFocused }: HarnessWindow
): DevicePage {
  return {
    setFocused: (focused) => page.hear(() => setFocused(focused)),
    turn: (next) => {
      if (next === 'shown') page.turn(next);
      setForeground(next === 'shown');
      page.turn(next);
    },
    runFreely: () => page.turn('shown'),
  };
}

function harnessBasePorts(
  deps: HarnessClientEnvDeps,
  id: string,
  page: HarnessPage
) {
  const { session, timers, net } = deps;
  const signals = createPartitionAwareDeviceSignals({
    session,
    net,
    ...(deps.serverIds === undefined ? {} : { serverIds: deps.serverIds }),
    id,
  });
  return {
    ...createInMemoryClientPorts({
      clock: session.ports.clock,
      timers,
      origin: HARNESS_SERVER_URL,
    }),
    frame: harnessFramePort(session.scheduler.underlying, page),
    network: signals.network,
    lifecycle: signals.lifecycle,
    windowFocus: signals.windowFocus,
    devicePage: shownTo(page, signals.window),
    clock: session.ports.clock,
    timers,
  };
}

async function resetHarnessClientStorage(args: {
  readonly namespace: string;
  readonly kv: ClientEnv['kv'];
  readonly secureStorage: ClientEnv['secureStorage'];
  readonly hardReload: ClientEnv['hardReload'];
  readonly returnTo?: string;
}): Promise<void> {
  clearProductHarnessClientDurable(args.namespace);
  if (args.kv instanceof KvImplInMemory) args.kv.clearForTest();
  await Promise.all([
    args.secureStorage.write(SESSION_TOKEN_KEY, null),
    args.secureStorage.write(DEVICE_ID_KEY, null),
    args.secureStorage.write(LAST_LOCAL_ACCOUNT_ID_KEY, null),
  ]);
  args.hardReload(args.returnTo ?? '/');
}

function createClientBrowserAndAuth(args: {
  readonly passkeyIds: CreateId;
  readonly session: Session;
  readonly id: string;
  readonly browserFetch: HarnessBrowser['fetch'];
  readonly clock: ClientEnv['clock'];
  readonly timers: ClientEnv['timers'];
  readonly secureStorage: ClientEnv['secureStorage'];
}) {
  let setPendingUsername: (username: string) => void = () => undefined;
  const browser = createHarnessBrowser({
    network: args.browserFetch,
    appOrigin: () =>
      'location' in globalThis ? globalThis.location.origin : null,
    onAuthSuccess: () =>
      setPendingUsername(fixtureSignupName(args.session, args.id)),
  });
  const passkeys = createPasskeyKeychainEmulator(args.passkeyIds).device(
    HARNESS_WEB_ORIGIN
  );
  const authFactory = harnessAuthClientFactory({
    clock: args.clock,
    timers: args.timers,
    secureStorage: args.secureStorage,
    openAuthSession: browser.openAuthSession,
    passkeyDevice: {
      create: async (options) => {
        setPendingUsername(fixtureSignupName(args.session, args.id));
        return await passkeys.create(options);
      },
      get: async (options) => await passkeys.get(options),
    },
  });
  setPendingUsername = authFactory.setPendingUsername;
  return { browser, createAuthClient: authFactory.createAuthClient };
}

type HarnessClientArgs = {
  readonly id: string;
  readonly clientSql: Map<string, HarnessSql>;
  readonly namespace: string;
};

export function clientIdGenerator(seed: bigint, device: string) {
  return createSeededCreateId(
    createSeededRng(`${seed.toString()}:${device}`).random
  );
}

function pageOf(world: HarnessClientEnvDeps): HarnessPage {
  return createHarnessPage({
    clock: world.session.scheduler.underlying.clock,
    timers: world.timers,
  });
}

export function makeHarnessClientEnv(
  world: HarnessClientEnvDeps,
  args: HarnessClientArgs
): {
  readonly env: ClientEnv;
  readonly browser: HarnessBrowser;
  readonly page: DevicePage;
} {
  const page = pageOf(world);
  const deps = { ...world, timers: page.timers };
  const { session, seed, timers } = deps;
  const { id, clientSql, namespace: ns } = args;
  const { server, browserFetch } = clientNetwork(deps, id);
  const secureStorage = clientSecureStorage(ns);
  const kv = clientKv(ns);
  const { browser, createAuthClient } = createClientBrowserAndAuth({
    passkeyIds: clientIdGenerator(seed, `keychain:${ns}`),
    session,
    id,
    browserFetch,
    clock: session.ports.clock,
    timers,
    secureStorage,
  });
  const events = clientEvents(deps, id);
  const { devicePage, ...basePorts } = harnessBasePorts(deps, id, page);
  const { pushOn } = deps.composition;
  const env = assembleClientEnv({
    ...basePorts,
    ...(pushOn === undefined
      ? {}
      : { push: () => Promise.resolve(pushOn(id)) }),
    sessionIdentity: clientSessionIdentity(secureStorage),
    createId: clientIdGenerator(seed, `client:${ns}`),
    random: deps.roomNode.clientRandom ?? session.ports.random,
    seed,
    server: server.fetch,
    getEvents: events.current,
    createPubSub: events.open,
    openSqlClient: clientSqlOpener(deps, id, clientSql, secureStorage),
    kv,
    secureStorage,
    room: clientRoomTransport(deps, id),
    serverUrl: HARNESS_SERVER_URL,
    createAuthClient,
    resetLocalStorage: (returnTo?: string) =>
      resetHarnessClientStorage({
        namespace: ns,
        kv,
        secureStorage,
        hardReload: env.hardReload,
        ...(returnTo === undefined ? {} : { returnTo }),
      }),
    originAvailability: server.availability,
    openExternalUrl: browser.openExternalUrl,
    resolveDatabaseName: ({ userId }) => `${ns}_${userId}`,
    moderation: harnessDeviceModeration(deps, id),
  });
  return { env, browser, page: devicePage };
}
