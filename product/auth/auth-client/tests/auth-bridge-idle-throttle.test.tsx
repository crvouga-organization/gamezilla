import { afterEach, expect, test } from 'bun:test';
import {
  AuthBridge,
  FOREGROUND_REFRESH_THROTTLE_MS,
  SESSION_REVALIDATE_MS,
  triggerImmediateSessionRevalidation,
  WARM_BOOT_REFRESH_TTL_MS,
} from '@libs/auth-client-ts/auth-bridge';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
  resolveWarmBootRefreshedAt,
  shouldSkipForegroundRefresh,
} from '@libs/auth-client-ts/auth-bridge-refresh';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_EXTERNAL_USER_ID_KEY,
  SESSION_REFRESHED_AT_KEY,
  SESSION_TOKEN_KEY,
  SIGNED_OUT_NOTICE_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import type { AuthSessionState } from '@pkgs/auth-root-shared-ts/auth-session-state';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { AppLifecycleProvider } from '@pkgs/device-client-ts/solid';
import { HttpClientProvider } from '@pkgs/http-client-client-ts/solid';
import type { HttpFetch } from '@pkgs/http-client-shared-ts/types';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { createControllableLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, render } from '@solidjs/testing-library';
import { authClientPortDouble } from './auth-client-port-double';

afterEach(cleanup);

async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function hydratedPort(args: {
  readonly expiresAt: Date | null;
  readonly externalUserId?: string;
  readonly onSessionRefresh: () => void;
}): AuthClientPort {
  const state: AuthSessionState = {
    isHydrated: true,
    error: null,
    session: {
      externalUserId: args.externalUserId ?? 'ext-1',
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

function renderBridge(args: {
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly control: ReturnType<typeof createControllableLifecycle>;
  readonly store: ReturnType<typeof createSecureStorageStore>;
  readonly fetchFn: HttpFetch;
  readonly port: AuthClientPort;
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
                    <AuthBridge>{null}</AuthBridge>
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

async function mountBridge(args?: {
  readonly initialNowMs?: number;
  readonly expiresAt?: string | null;
  readonly externalUserId?: string;
  readonly backingStorage?: ReturnType<typeof createInMemorySecureStorage>;
}) {
  const time = createHarnessClock({
    startMs: args?.initialNowMs ?? 1_000_000,
  });
  const control = createControllableLifecycle({ foreground: true });
  const backing = args?.backingStorage ?? createInMemorySecureStorage();
  const store = createSecureStorageStore(backing);
  if (args?.backingStorage === undefined) {
    await store.write(SESSION_TOKEN_KEY, 'tok-1');
    await store.write(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
    if (args?.expiresAt) {
      await store.write(SESSION_EXPIRES_AT_KEY, args.expiresAt);
    }
  }
  let refreshPosts = 0;
  let sessionRevalidates = 0;
  const fetchFn: HttpFetch = async () => {
    refreshPosts += 1;
    return new Response(JSON.stringify({ accountId: 'acc-1' }), {
      headers: { 'content-type': 'application/json' },
    });
  };
  const port = hydratedPort({
    expiresAt: args?.expiresAt ? new Date(args.expiresAt) : null,
    ...(args?.externalUserId === undefined
      ? {}
      : { externalUserId: args.externalUserId }),
    onSessionRefresh: () => {
      sessionRevalidates += 1;
    },
  });
  const view = renderBridge({ time, control, store, fetchFn, port });
  await settle();
  return {
    view,
    time,
    control,
    backing,
    store,
    refreshPosts: () => refreshPosts,
    sessionRevalidates: () => sessionRevalidates,
  };
}

test('SESSION_REVALIDATE_MS is 60 minutes and pauses while backgrounded', async () => {
  expect(SESSION_REVALIDATE_MS).toBe(3_600_000);
  const app = await mountBridge();
  expect(app.sessionRevalidates()).toBe(0);

  app.time.clock.advance(60_000);
  await settle();
  expect(app.sessionRevalidates()).toBe(0);

  app.time.clock.advance(SESSION_REVALIDATE_MS - 60_000);
  await settle();
  expect(app.sessionRevalidates()).toBe(1);

  app.control.setForeground(false);
  app.time.clock.advance(SESSION_REVALIDATE_MS * 3);
  await settle();
  expect(app.sessionRevalidates()).toBe(1);

  app.control.setForeground(true);
  app.time.clock.advance(SESSION_REVALIDATE_MS);
  await settle();
  expect(app.sessionRevalidates()).toBe(2);

  app.view.unmount();
});

test('foreground refresh is throttled within 30 minutes of last successful refresh unless token is near expiry', async () => {
  expect(FOREGROUND_REFRESH_THROTTLE_MS).toBe(1_800_000);
  expect(WARM_BOOT_REFRESH_TTL_MS).toBe(1_800_000);
  const startMs = 1_000_000;
  const farExpiry = new Date(startMs + 60 * 60 * 1000).toISOString();
  const app = await mountBridge({
    initialNowMs: startMs,
    expiresAt: farExpiry,
  });
  expect(app.refreshPosts()).toBe(1);

  app.control.setForeground(false);
  app.time.clock.advance(60_000);
  app.control.setForeground(true);
  await settle();
  expect(app.refreshPosts()).toBe(1);

  app.control.setForeground(false);
  app.time.clock.advance(FOREGROUND_REFRESH_THROTTLE_MS);
  app.control.setForeground(true);
  await settle();
  expect(app.refreshPosts()).toBe(2);
  app.view.unmount();

  const nearExpiry = new Date(startMs + 30_000).toISOString();
  const expiringApp = await mountBridge({
    initialNowMs: startMs,
    expiresAt: nearExpiry,
  });
  expect(expiringApp.refreshPosts()).toBe(1);
  expiringApp.control.setForeground(false);
  expiringApp.time.clock.advance(10_000);
  expiringApp.control.setForeground(true);
  await settle();
  expect(expiringApp.refreshPosts()).toBe(2);
  expiringApp.view.unmount();
});

test('warm reload within WARM_BOOT_REFRESH_TTL_MS makes 0 /identity/refresh requests', async () => {
  const startMs = 1_000_000;
  const farExpiry = new Date(startMs + 2 * 60 * 60 * 1000).toISOString();
  const firstBoot = await mountBridge({
    initialNowMs: startMs,
    expiresAt: farExpiry,
  });
  expect(firstBoot.refreshPosts()).toBe(1);
  expect(firstBoot.store.getValue(SESSION_REFRESHED_AT_KEY)).toBe(
    String(startMs)
  );
  firstBoot.view.unmount();

  const warmReload = await mountBridge({
    initialNowMs: startMs + 10 * 60 * 1000,
    expiresAt: farExpiry,
    backingStorage: firstBoot.backing,
  });
  expect(warmReload.refreshPosts()).toBe(0);

  warmReload.control.setForeground(false);
  warmReload.time.clock.advance(5 * 60 * 1000);
  warmReload.control.setForeground(true);
  await settle();
  expect(warmReload.refreshPosts()).toBe(0);

  warmReload.control.setForeground(false);
  warmReload.time.clock.advance(15 * 60 * 1000);
  warmReload.control.setForeground(true);
  await settle();
  expect(warmReload.refreshPosts()).toBe(1);
  warmReload.view.unmount();
});

function endedPort(error: Error | null): AuthClientPort {
  const state: AuthSessionState = { isHydrated: true, error, session: null };
  return authClientPortDouble({
    provider: 'test',
    session: {
      getSnapshot: () => state,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
  });
}

async function reopenWithoutSession(args: {
  readonly server: 'accepts the sign-in' | 'refuses the sign-in';
  readonly error: Error | null;
}) {
  const farExpiry = new Date(1_000_000 + 2 * 60 * 60 * 1000).toISOString();
  const lastRun = await mountBridge({
    initialNowMs: 1_000_000,
    expiresAt: farExpiry,
  });
  lastRun.view.unmount();
  await lastRun.store.write(SESSION_EXTERNAL_USER_ID_KEY, 'ext-1');
  const asked: string[] = [];
  const time = createHarnessClock({ startMs: 1_000_000 + 60_000 });
  const store = createSecureStorageStore(lastRun.backing);
  const view = renderBridge({
    time,
    control: createControllableLifecycle({ foreground: true }),
    store,
    fetchFn: async (input) => {
      const { pathname } = new URL(String(input), 'http://localhost');
      asked.push(pathname);
      if (pathname.endsWith('/identity/refresh'))
        return args.server === 'accepts the sign-in'
          ? Response.json({ accountId: 'acc-1' })
          : Response.json({ error: 'session ended' }, { status: 401 });
      return Response.json({ userId: 'guest-1', isAnon: true });
    },
    port: endedPort(args.error),
  });
  await settle();
  const kept = {
    token: store.getValue(SESSION_TOKEN_KEY),
    account: store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY),
    expiresAt: store.getValue(SESSION_EXPIRES_AT_KEY),
    externalUserId: store.getValue(SESSION_EXTERNAL_USER_ID_KEY),
    notice: store.getValue(SIGNED_OUT_NOTICE_KEY),
  };
  view.unmount();
  return {
    kept,
    refreshes: asked.filter((path) => path.endsWith('/identity/refresh')),
    farExpiry,
  };
}

test('an app opened after its account signed out everywhere leaves the account and says so', async () => {
  const { kept, refreshes } = await reopenWithoutSession({
    server: 'refuses the sign-in',
    error: null,
  });
  expect(refreshes).toHaveLength(1);
  expect(kept.token).toBeNull();
  expect(kept.account).not.toBe('acc-1');
  expect(kept.notice).not.toBeNull();
});

test('an app whose session could not be read keeps an account the server still accepts', async () => {
  const { kept, refreshes, farExpiry } = await reopenWithoutSession({
    server: 'accepts the sign-in',
    error: null,
  });
  expect(refreshes).toHaveLength(1);
  expect(kept).toEqual({
    token: 'tok-1',
    account: 'acc-1',
    expiresAt: farExpiry,
    externalUserId: 'ext-1',
    notice: null,
  });
});

test('an app opened while offline keeps its account and asks nothing', async () => {
  const { kept, refreshes } = await reopenWithoutSession({
    server: 'refuses the sign-in',
    error: new Error('offline'),
  });
  expect(refreshes).toEqual([]);
  expect(kept.token).toBe('tok-1');
  expect(kept.account).toBe('acc-1');
});

test('warm reload refreshes when stale or after immediate session revalidation', async () => {
  const startMs = 1_000_000;
  const farExpiry = new Date(startMs + 4 * 60 * 60 * 1000).toISOString();
  const firstBoot = await mountBridge({
    initialNowMs: startMs,
    expiresAt: farExpiry,
  });
  expect(firstBoot.refreshPosts()).toBe(1);
  firstBoot.view.unmount();

  const staleReload = await mountBridge({
    initialNowMs: startMs + WARM_BOOT_REFRESH_TTL_MS,
    expiresAt: farExpiry,
    backingStorage: firstBoot.backing,
  });
  expect(staleReload.refreshPosts()).toBe(1);

  triggerImmediateSessionRevalidation({ reason: 'auth_error_401' });
  await settle();
  expect(staleReload.store.getValue(SESSION_REFRESHED_AT_KEY)).toBeNull();
  staleReload.view.unmount();

  const afterInvalidation = await mountBridge({
    initialNowMs: startMs + WARM_BOOT_REFRESH_TTL_MS + 1_000,
    expiresAt: farExpiry,
    backingStorage: firstBoot.backing,
  });
  expect(afterInvalidation.refreshPosts()).toBe(1);
  afterInvalidation.view.unmount();
});

test('warm reload refreshes when token is near expiry or external user changed', async () => {
  const startMs = 1_000_000;
  const farExpiry = new Date(startMs + 4 * 60 * 60 * 1000).toISOString();
  const nearExpiryBacking = createInMemorySecureStorage();
  const nearExpiry = new Date(startMs + 30_000).toISOString();
  await nearExpiryBacking.setItem(SESSION_TOKEN_KEY, 'tok-1');
  await nearExpiryBacking.setItem(
    DEVICE_ID_KEY,
    '11111111-1111-4111-8111-111111111111'
  );
  await nearExpiryBacking.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, 'acc-1');
  await nearExpiryBacking.setItem(SESSION_EXPIRES_AT_KEY, nearExpiry);
  await nearExpiryBacking.setItem(SESSION_REFRESHED_AT_KEY, String(startMs));

  const expiringReload = await mountBridge({
    initialNowMs: startMs + 5_000,
    expiresAt: nearExpiry,
    backingStorage: nearExpiryBacking,
  });
  expect(expiringReload.refreshPosts()).toBe(1);
  expiringReload.view.unmount();

  const switchedBacking = createInMemorySecureStorage();
  await switchedBacking.setItem(SESSION_TOKEN_KEY, 'tok-1');
  await switchedBacking.setItem(
    DEVICE_ID_KEY,
    '11111111-1111-4111-8111-111111111111'
  );
  await switchedBacking.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, 'acc-1');
  await switchedBacking.setItem(SESSION_EXPIRES_AT_KEY, farExpiry);
  await switchedBacking.setItem(SESSION_EXTERNAL_USER_ID_KEY, 'ext-old');
  await switchedBacking.setItem(SESSION_REFRESHED_AT_KEY, String(startMs));

  const switchedApp = await mountBridge({
    initialNowMs: startMs + 1_000,
    expiresAt: farExpiry,
    externalUserId: 'ext-new',
    backingStorage: switchedBacking,
  });
  expect(switchedApp.refreshPosts()).toBe(1);
  switchedApp.view.unmount();
});

test('AuthBridgeRefresh persists and clears SESSION_REFRESHED_AT_KEY and enforces warm-boot guards', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  const time = createHarnessClock({ startMs: 2_000_000 });
  const deps: AuthBridgeRefreshDeps = {
    apiUrl: 'http://localhost',
    deviceId: 'device-1',
    fetchFn: async (input) => {
      const url = String(input);
      if (url.includes('/identity/refresh')) {
        return new Response(JSON.stringify({ accountId: 'acc-1' }), {
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ userId: 'anon-1', isAnon: true }), {
        headers: { 'content-type': 'application/json' },
      });
    },
    store,
    log: createNoopLogger(),
    timers: time.timers,
    createId: () => '22222222-2222-4222-8222-222222222222',
    lastSyncedTokenRef: { current: null },
    lastSyncedAtRef: { current: null },
    inFlightRef: { current: false },
    pendingTokenRef: { current: null },
    signingInTokenRef: { current: null },
    signOutIntentRef: { current: false },
  };
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();
  expect(shouldSkipForegroundRefresh({ deps, expiresAt: null })).toBe(false);

  deps.now = time.clock.now;
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();

  await new AuthBridgeRefresh(deps).runRefresh({
    token: 'fresh-tok',
    expiresAt: null,
    externalUserId: null,
    force: true,
  });
  expect(store.getValue(SESSION_REFRESHED_AT_KEY)).toBe('2000000');
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: 'invalid-date' })).toBe(
    2_000_000
  );

  await store.write(SESSION_REFRESHED_AT_KEY, 'not-a-number');
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();

  await store.write(SESSION_REFRESHED_AT_KEY, String(time.clock.now() + 1_000));
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();

  await store.write(SESSION_REFRESHED_AT_KEY, String(time.clock.now()));
  await new AuthBridgeRefresh(deps).handleSignedOut();
  expect(store.getValue(SESSION_REFRESHED_AT_KEY)).toBeNull();
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();
});
