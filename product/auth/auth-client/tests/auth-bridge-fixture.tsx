import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { AuthSessionState } from '@platform/sign-in-shared/auth-session-state';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthBridge } from '@product/auth-client/auth-bridge';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { render } from '@solidjs/testing-library';
import { authClientPortDouble } from './auth-client-port-double';

export async function settle(): Promise<void> {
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

export function renderBridge(args: {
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

export async function mountBridge(args?: {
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
