import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import {
  createAlwaysAvailableOrigin,
  createHealthOriginAvailability,
  type OriginAvailability,
} from '@platform/http-client-shared/origin-availability';
import type { HttpFetch } from '@platform/http-client-shared/types';
import {
  HttpClientProvider,
  OriginAvailabilityProvider,
} from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { AuthSessionState } from '@platform/sign-in-shared/auth-session-state';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
  type SyncStatusListener,
} from '@platform/sync-engine-snapshots-client/sync-status';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  AuthBridge,
  type AuthRevocationSubscriber,
  notifyAuthHttpStatus,
  triggerImmediateSessionRevalidation,
} from '@product/auth-client/auth-bridge';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthSyncBridge } from '@product/auth-client/auth-sync-bridge';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  type AuthRevocationPublisher,
  publishAuthRevocation,
} from '@product/auth-shared/account-privacy';
import {
  DEVICE_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup, render } from '@solidjs/testing-library';
import { authClientPortDouble } from './auth-client-port-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function createFakeChannel(): AuthRevocationSubscriber &
  AuthRevocationPublisher {
  const topics = new Map<string, Set<(data: unknown) => void>>();
  return {
    publish: (topic, data) => {
      for (const handler of [...(topics.get(topic) ?? [])]) handler(data);
    },
    subscribe: (topic, handler) => {
      let set = topics.get(topic);
      if (set === undefined) {
        set = new Set();
        topics.set(topic, set);
      }
      set.add(handler);
      return () => {
        set.delete(handler);
      };
    },
  };
}

function createStatusController(
  initial: SyncEngineStatus = INITIAL_SYNC_STATUS
) {
  let snapshot = initial;
  const listeners = new Set<SyncStatusListener>();
  return {
    subscription: {
      getSnapshot: () => snapshot,
      subscribe: (listener: SyncStatusListener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    emit: (next: Partial<SyncEngineStatus>) => {
      snapshot = { ...snapshot, ...next };
      for (const listener of [...listeners]) listener(snapshot);
    },
  };
}

function hydratedPort(args: {
  readonly expiresAt: Date | null;
  readonly onSessionRefresh: () => void;
}): AuthClientPort {
  const state: AuthSessionState = {
    isHydrated: true,
    error: null,
    session: {
      externalUserId: 'ext-1',
      accountId: 'acc-1',
      email: null,
      expiresAt: args.expiresAt,
      authenticatedAt: null,
    },
  };
  return {
    ...authClientPortDouble({
      provider: 'test',
      session: {
        getSnapshot: () => state,
        subscribe: () => () => undefined,
        refresh: async () => {
          args.onSessionRefresh();
        },
      },
    }),
    getFreshToken: () => Promise.resolve('tok-1'),
  };
}

function renderRevocationTree(args: {
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly control: ReturnType<typeof createControllableLifecycle>;
  readonly store: ReturnType<typeof createSecureStorageStore>;
  readonly fetchFn: HttpFetch;
  readonly port: AuthClientPort;
  readonly origin: OriginAvailability;
  readonly engine: ReturnType<typeof syncEngineDouble>;
  readonly revocationChannel?: AuthRevocationSubscriber | undefined;
  readonly withSyncBridge?: boolean | undefined;
}) {
  return render(() => (
    <ClockProvider clock={args.time.clock} timers={args.time.timers}>
      <AppLifecycleProvider value={args.control.lifecycle}>
        <IdProvider
          createId={() => '22222222-2222-4222-8222-222222222222'}
          random={() => 0.5}
        >
          <LoggerProvider value={createNoopLogger()}>
            <HttpClientProvider value={{ fetch: args.fetchFn }}>
              <SecureStorageStoreProvider value={args.store}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'http://localhost' }}
                >
                  <AuthClientProvider port={args.port}>
                    <OriginAvailabilityProvider value={args.origin}>
                      <AuthBridge revocationChannel={args.revocationChannel}>
                        {args.withSyncBridge === true ? (
                          <SyncEngineProvider value={args.engine}>
                            <AuthSyncBridge>{null}</AuthSyncBridge>
                          </SyncEngineProvider>
                        ) : null}
                      </AuthBridge>
                    </OriginAvailabilityProvider>
                  </AuthClientProvider>
                </ConfigServiceProvider>
              </SecureStorageStoreProvider>
            </HttpClientProvider>
          </LoggerProvider>
        </IdProvider>
      </AppLifecycleProvider>
    </ClockProvider>
  ));
}

async function mountRevocationApp(args?: {
  readonly origin?: OriginAvailability;
  readonly revocationChannel?: AuthRevocationSubscriber;
  readonly withSyncBridge?: boolean;
}) {
  const time = createHarnessClock({ startMs: 1_000_000 });
  const control = createControllableLifecycle({
    foreground: true,
    online: true,
  });
  const store = createSecureStorageStore(createInMemorySecureStorage());
  const farExpiry = new Date(1_000_000 + 60 * 60 * 1000).toISOString();
  await store.write(SESSION_TOKEN_KEY, 'tok-1');
  await store.write(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
  await store.write(SESSION_EXPIRES_AT_KEY, farExpiry);

  let refreshPosts = 0;
  let sessionRevalidates = 0;
  const fetchFn: HttpFetch = async () => {
    refreshPosts += 1;
    return new Response(JSON.stringify({ accountId: 'acc-1' }), {
      headers: { 'content-type': 'application/json' },
    });
  };
  const port = hydratedPort({
    expiresAt: new Date(farExpiry),
    onSessionRefresh: () => {
      sessionRevalidates += 1;
    },
  });
  const syncStatus = createStatusController();
  const engine = syncEngineDouble({ status: syncStatus.subscription });
  const view = renderRevocationTree({
    time,
    control,
    store,
    fetchFn,
    port,
    engine,
    origin: args?.origin ?? createAlwaysAvailableOrigin(),
    revocationChannel: args?.revocationChannel,
    withSyncBridge: args?.withSyncBridge,
  });
  await settle();
  return {
    view,
    time,
    control,
    syncStatus,
    refreshPosts: () => refreshPosts,
    sessionRevalidates: () => sessionRevalidates,
  };
}

test('a session mounted during an outage revalidates once per recovery and stops on unmount', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
  const origin = createHealthOriginAvailability({
    healthUrl: 'https://example.test/health',
    fetch: async () => new Response(),
    clock,
    timers,
  });
  origin.noteSuccess();
  origin.noteNetworkFailure();
  const app = await mountRevocationApp({ origin });
  expect(app.sessionRevalidates()).toBe(0);
  origin.noteSuccess();
  origin.noteSuccess();
  await settle();
  expect(app.sessionRevalidates()).toBe(1);
  origin.noteNetworkFailure();
  origin.noteSuccess();
  await settle();
  expect(app.sessionRevalidates()).toBe(2);
  app.view.unmount();
  origin.noteNetworkFailure();
  origin.noteSuccess();
  await settle();
  expect(app.sessionRevalidates()).toBe(2);
});

test('server-pushed revocation triggers immediate session refresh while normal idle stays silent', async () => {
  const channel = createFakeChannel();
  const app = await mountRevocationApp({ revocationChannel: channel });
  expect(app.sessionRevalidates()).toBe(0);

  app.time.clock.advance(10 * 60 * 1000);
  await settle();
  expect(app.sessionRevalidates()).toBe(0);

  await channel.publish('user:acc-1', {
    pushSeq: '1',
    tables: ['notes'],
  });
  await publishAuthRevocation({
    publisher: channel,
    accountId: 'acc-other',
    reason: 'account_withdrawn',
    now: app.time.clock.now,
  });
  await settle();
  expect(app.sessionRevalidates()).toBe(0);

  await publishAuthRevocation({
    publisher: channel,
    accountId: 'acc-1',
    reason: 'account_withdrawn',
    now: app.time.clock.now,
  });
  await settle();
  expect(app.sessionRevalidates()).toBe(1);

  app.view.unmount();
});

test('401 auth error triggers immediate revalidation and clears the foreground refresh throttle', async () => {
  const app = await mountRevocationApp();
  expect(app.sessionRevalidates()).toBe(0);
  expect(app.refreshPosts()).toBe(1);

  expect(notifyAuthHttpStatus(500, 'acc-1')).toBe(false);
  await settle();
  expect(app.sessionRevalidates()).toBe(0);

  expect(notifyAuthHttpStatus(401, 'acc-1')).toBe(true);
  await settle();
  expect(app.sessionRevalidates()).toBe(1);

  app.control.setForeground(false);
  app.time.clock.advance(5_000);
  app.control.setForeground(true);
  await settle();
  expect(app.refreshPosts()).toBe(2);

  triggerImmediateSessionRevalidation({
    reason: 'manual',
    accountId: 'acc-other',
  });
  await settle();
  expect(app.sessionRevalidates()).toBe(1);

  app.view.unmount();
});

test('a doubt about the sign-in that comes up offline is settled once the app is online and in view', async () => {
  const app = await mountRevocationApp();
  app.control.setOnline(false);
  expect(notifyAuthHttpStatus(401, 'acc-1')).toBe(true);
  await settle();
  expect(app.sessionRevalidates()).toBe(0);

  app.control.setForeground(false);
  app.control.setOnline(true);
  await settle();
  expect(app.sessionRevalidates()).toBe(0);

  app.control.setForeground(true);
  await settle();
  expect(app.sessionRevalidates()).toBe(1);

  app.control.setForeground(false);
  app.control.setForeground(true);
  await settle();
  expect(app.sessionRevalidates()).toBe(1);
  app.view.unmount();
});

// regression: every-returning-connection-checks-the-sign-in
test('a connection that comes back asks nothing about the sign-in, because the connection itself needs one', async () => {
  const app = await mountRevocationApp({ withSyncBridge: true });
  expect(app.refreshPosts()).toBe(1);

  app.syncStatus.emit({ connection: 'connected', online: true });
  app.syncStatus.emit({ connection: 'disconnected', online: true });
  app.syncStatus.emit({ connection: 'connected', online: true });
  app.control.setOnline(false);
  app.syncStatus.emit({ connection: 'disconnected', online: false });
  app.control.setOnline(true);
  app.syncStatus.emit({ connection: 'connected', online: true });
  await settle();
  expect(app.sessionRevalidates()).toBe(0);
  expect(app.refreshPosts()).toBe(1);
  app.view.unmount();
});
