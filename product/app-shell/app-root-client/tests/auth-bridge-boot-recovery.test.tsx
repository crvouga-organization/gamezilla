import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionState,
} from '@platform/sign-in-shared/auth-session-state';
import { alwaysOnLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { Observation } from '@platform/ui-evidence-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  AuthBridge,
  DUE_CHECK_EVERY_MS,
} from '@product/auth-client/auth-bridge';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { render } from '@solidjs/testing-library';
import { authClientPortDouble } from './auth-client-port-double';

function recoveringPort(
  onRefresh: () => void = () => undefined
): AuthClientPort {
  let state: AuthSessionState = AUTH_SESSION_INITIAL;
  const listeners = new Set<() => void>();
  return authClientPortDouble({
    getFreshToken: () => Promise.resolve('saved-session'),
    session: {
      getSnapshot: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      refresh: async () => {
        onRefresh();
        state = {
          isHydrated: true,
          error: null,
          session: {
            externalUserId: 'external-user',
            accountId: null,
            email: null,
            expiresAt: null,
            authenticatedAt: null,
          },
        };
        for (const listener of listeners) listener();
      },
    },
  });
}

async function recovery(onSessionRefresh?: () => void) {
  const time = createHarnessClock();
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await store.write(SESSION_TOKEN_KEY, 'saved-session');
  await store.write(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
  let online = false;
  let attempts = 0;
  const fetch: HttpFetch = async () => {
    attempts += 1;
    if (!online)
      throw new HttpNetworkError('The connection is currently unavailable.');
    return new Response(JSON.stringify({ accountId: 'restored-account' }), {
      headers: { 'content-type': 'application/json' },
    });
  };
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <AppLifecycleProvider value={alwaysOnLifecycle()}>
        <IdProvider
          createId={() => '22222222-2222-4222-8222-222222222222'}
          random={() => 0.5}
        >
          <LoggerProvider value={createNoopLogger()}>
            <HttpClientProvider value={{ fetch }}>
              <SecureStorageStoreProvider value={store}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'http://localhost' }}
                >
                  <AuthClientProvider port={recoveringPort(onSessionRefresh)}>
                    <AuthBridge>
                      <Observation />
                    </AuthBridge>
                  </AuthClientProvider>
                </ConfigServiceProvider>
              </SecureStorageStoreProvider>
            </HttpClientProvider>
          </LoggerProvider>
        </IdProvider>
      </AppLifecycleProvider>
    </ClockProvider>
  ));
  return {
    ...view,
    time,
    store,
    attempts: () => attempts,
    reconnect: () => {
      online = true;
    },
  };
}

test('a saved session with no account recovers after its first refresh fails', async () => {
  const boot = await recovery();
  for (let turn = 0; turn < 100 && boot.attempts() === 0; turn += 1) {
    await Promise.resolve();
  }
  expect(boot.attempts()).toBe(1);
  expect(boot.store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBeNull();
  boot.reconnect();
  boot.time.clock.advance(DUE_CHECK_EVERY_MS);
  for (
    let turn = 0;
    turn < 100 && boot.store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY) === null;
    turn += 1
  ) {
    await Promise.resolve();
  }
  expect(boot.store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY)).toBe(
    'restored-account'
  );
  expect(boot.store.getValue(SESSION_TOKEN_KEY)).toBe('saved-session');
  boot.unmount();
});

// regression: privacy-proof-unknown-after-reopen
test('a reopened app that never checked its saved session asks the server about it at once', async () => {
  let sessionChecks = 0;
  const boot = await recovery(() => {
    sessionChecks += 1;
  });
  for (let turn = 0; turn < 100 && sessionChecks === 0; turn += 1) {
    await Promise.resolve();
  }
  expect(sessionChecks).toBe(1);
  boot.unmount();
});
