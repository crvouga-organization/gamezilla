import { afterEach, expect, test } from 'bun:test';
import {
  AuthBridge,
  FOREGROUND_REFRESH_THROTTLE_MS,
  SESSION_REVALIDATE_MS,
} from '@libs/auth-client-ts/auth-bridge';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
import {
  DEVICE_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_TOKEN_KEY,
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
}) {
  const time = createHarnessClock({
    startMs: args?.initialNowMs ?? 1_000_000,
  });
  const control = createControllableLifecycle({ foreground: true });
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await store.write(SESSION_TOKEN_KEY, 'tok-1');
  await store.write(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
  if (args?.expiresAt) {
    await store.write(SESSION_EXPIRES_AT_KEY, args.expiresAt);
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
    refreshPosts: () => refreshPosts,
    sessionRevalidates: () => sessionRevalidates,
  };
}

test('SESSION_REVALIDATE_MS is 30 minutes and pauses while backgrounded', async () => {
  expect(SESSION_REVALIDATE_MS).toBe(1_800_000);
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

test('foreground refresh is throttled within 15 minutes of last successful refresh unless token is near expiry', async () => {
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
