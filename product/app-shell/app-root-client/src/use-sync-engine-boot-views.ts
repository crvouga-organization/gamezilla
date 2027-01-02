import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import type { SyncClientAuth } from '@platform/sync-engine-client/sync-http-client';
import type { ReleasedAnswers } from '@platform/sync-engine-results-shared/released-answers';
import { traceBrowserStartup } from '@product/app-env-client/browser-boundaries';
import {
  useClientEnv,
  useSyncEnginePool,
} from '@product/app-env-client/client-env-context';
import type { SyncApiFetch } from '@product/app-env-client/sync-api';
import { exposeLocalSqlForTests } from '@product/app-root-shared/test-local-sql';
import { notifyAuthHttpStatus } from '@product/auth-client/session-invalidation';
import { useGetFreshAuthToken } from '@product/auth-client/use-fresh-auth-token';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import { useAppData, useReleasedAnswers } from './app-subs-context';
import { BOOT_STUCK_MESSAGE } from './boot-error-message';
import type {
  ReadySyncEngine,
  SyncEngineBootAttempt,
} from './create-sync-engine-boot-state';
import { createSyncEngineBootState } from './create-sync-engine-boot-state';
import { useAppHost } from './embedded-app-context';
import { useLocalIdentity } from './identity-context';
import { originAvailabilityFor } from './origin-availability-for-env';
import { useStartOverAfterSleep } from './start-over-after-sleep';

const BOOT_STUCK_MS = 30_000;

function bootStuckError(): Error {
  const error = new Error(BOOT_STUCK_MESSAGE);
  error.name = 'BootStuckError';
  return error;
}

function buildSyncPoolOptions(args: {
  readonly env: ReturnType<typeof useClientEnv>;
  readonly loadApp: ReturnType<typeof useAppData>;
  readonly releasedAnswers: ReleasedAnswers | undefined;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken: ReturnType<typeof useGetFreshAuthToken>;
  readonly availability: ReturnType<typeof originAvailabilityFor>;
  readonly databaseName: string;
  readonly userId: string;
}) {
  const { env, availability } = args;
  return {
    loadApp: args.loadApp,
    openSqlClient: (openArgs: Parameters<typeof env.openSqlClient>[0]) =>
      env.openSqlClient(openArgs),
    syncLease: env.syncLease,
    ...(env.reconcileIntervalMs !== undefined
      ? { reconcileIntervalMs: env.reconcileIntervalMs }
      : {}),
    createPubSub: (pubSubArgs: Parameters<typeof env.createPubSub>[0]) =>
      env.directMessages.heardFrom(env.createPubSub(pubSubArgs)),
    ...(env.canSubscribe !== undefined
      ? { canSubscribe: env.canSubscribe }
      : {}),
    config: { getApiUrl: () => env.serverUrl },
    fetchFn: env.server satisfies SyncApiFetch,
    serverDemand: env.serverDemand,
    releasedAnswers: args.releasedAnswers,
    auth: args.auth,
    clock: env.clock,
    timers: env.timers,
    createId: env.createId,
    random: env.random,
    network: env.network,
    lifecycle: env.lifecycle,
    moderation: env.moderation,
    getFreshAuthToken: args.getFreshAuthToken,
    getMux: () => env.directMessages.mux,
    supportsLiveRequest: (name: string) =>
      env.directMessages.liveRequest?.supports(name) ?? false,
    onAuthHttpStatus: notifyAuthHttpStatus,
    databaseName: args.databaseName,
    userId: args.userId,
    ...(availability.kind === 'health'
      ? {
          waitUntilAvailable: (signal?: AbortSignal | null) =>
            availability.waitUntilAvailable(signal),
        }
      : {}),
  };
}

export function useOpenSyncEngine() {
  const env = useClientEnv();
  const loadApp = useAppData();
  const releasedAnswers = useReleasedAnswers();
  const pool = useSyncEnginePool();
  const identity = useLocalIdentity();
  const getFreshAuthToken = useGetFreshAuthToken();
  const availability = originAvailabilityFor(env);
  const auth: SyncClientAuth = {
    getAccountId: () => untrack(identity.userId),
    getDeviceId: () => untrack(identity.deviceId),
    getSessionToken: () => untrack(identity.sessionToken),
  };
  return (userId: string) =>
    pool.getOrCreate(
      buildSyncPoolOptions({
        env,
        loadApp,
        releasedAnswers,
        auth,
        getFreshAuthToken,
        availability,
        databaseName: env.resolveDatabaseName({ userId }),
        userId,
      })
    );
}

function useSyncBootAttempt(args: {
  readonly userId: Accessor<string>;
  readonly enabled: Accessor<boolean>;
}): Accessor<SyncEngineBootAttempt | null> {
  const open = useOpenSyncEngine();
  const loadApp = useAppData();
  const pool = useSyncEnginePool();
  return createMemo<SyncEngineBootAttempt | null>(() => {
    if (!args.enabled()) return null;
    const engine = open(args.userId());
    const ready: Promise<ReadySyncEngine> = Promise.all([
      engine,
      loadApp(),
    ]).then(([engine, app]) => ({
      engine,
      loadRegistry: () => pool.mutationRegistry(),
      turnGames: app.turnGames,
    }));
    return { ready };
  });
}

export type SyncEngineBootViews = {
  readonly bootError: Accessor<Error | null>;
  readonly ready: Accessor<ReadySyncEngine | null>;
  readonly stuckError: Accessor<Error | null>;
};

type SyncEngineBootViewsArgs = {
  readonly userId: Accessor<string>;
  readonly enabled?: Accessor<boolean> | undefined;
  readonly page?: PageLifecycle | undefined;
};

export function useSyncEngineBootViews(
  args: SyncEngineBootViewsArgs
): SyncEngineBootViews {
  const timers = useTimers();
  const host = useAppHost();
  const log = useLogger('sync-engine-boot');
  const enabled = args.enabled ?? (() => true);
  const attempt = useSyncBootAttempt({ userId: args.userId, enabled });

  const { wasPutToSleep } = useStartOverAfterSleep(
    args.page ?? webPageLifecycle(),
    () => untrack(boot).phase === 'loading'
  );
  const boot = createSyncEngineBootState({
    boot: attempt,
    warm: () => null,
    wasPutToSleep,
    onError: (error) =>
      log.error('local database boot failed', { error: error.message }),
  });
  createSteadyEffect(boot, (state) => {
    if (state.phase !== 'ready') return;
    const { engine } = state.ready;
    void traceBrowserStartup('client.sync.connect', () =>
      engine.connect()
    ).catch((error: unknown) =>
      log.error('sync engine connect failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    );
    return host.documentHistory ? exposeLocalSqlForTests(engine.db) : undefined;
  });

  const [stuck, setStuck] = createSignal(false);
  createSteadyEffect(
    () => ({ active: enabled(), phase: boot().phase }),
    ({ active, phase }) => {
      setStuck(false);
      if (!active || phase !== 'loading') return;
      const id = timers.setTimeout(
        () => setStuck(!wasPutToSleep()),
        BOOT_STUCK_MS
      );
      return () => timers.clearTimeout(id);
    }
  );

  return {
    bootError: () => {
      const state = boot();
      return state.phase === 'error' ? state.error : null;
    },
    ready: () => {
      const state = boot();
      return state.phase === 'ready' ? state.ready : null;
    },
    stuckError: () =>
      stuck() && boot().phase === 'loading' ? bootStuckError() : null,
  };
}
