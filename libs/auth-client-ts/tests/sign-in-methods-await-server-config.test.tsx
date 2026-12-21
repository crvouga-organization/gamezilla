import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
import { SignInCapabilitiesProvider } from '@libs/auth-client-ts/sign-in-capabilities-context';
import { useSignInMethods } from '@libs/auth-client-ts/use-sign-in-methods';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionStore,
} from '@pkgs/auth-root-shared-ts/auth-session-state';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { HttpClientProvider } from '@pkgs/http-client-client-ts/solid';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

const idleSession: AuthSessionStore = {
  getSnapshot: () => AUTH_SESSION_INITIAL,
  subscribe: () => () => undefined,
  refresh: () => Promise.resolve(undefined),
};

function engineAnswering(firstSyncError: string | null) {
  return syncEngineDouble({
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        lastError: firstSyncError,
      }),
      subscribe: () => () => undefined,
    },
  });
}

function Probe() {
  const methods = useSignInMethods(() => false);
  return (
    <Observation testId="methods">
      {`${methods.view().status} ${methods.view().providers.join()}`}
    </Observation>
  );
}

function Device(props: { readonly children: JSX.Element }): JSX.Element {
  const port = authClientPortDouble({
    provider: 'better-auth',
    session: idleSession,
  });
  const storage = createSecureStorageStore(createInMemorySecureStorage());
  return (
    <LoggerProvider value={createNoopLogger()}>
      <IdProvider createId={() => 'device'} random={() => 0}>
        <HttpClientProvider value={{ fetch }}>
          <ConfigServiceProvider
            value={{ getApiUrl: () => 'https://api.test' }}
          >
            <SecureStorageStoreProvider value={storage}>
              <AuthClientProvider port={port}>
                {props.children}
              </AuthClientProvider>
            </SecureStorageStoreProvider>
          </ConfigServiceProvider>
        </HttpClientProvider>
      </IdProvider>
    </LoggerProvider>
  );
}

function mount(firstSyncError: string | null) {
  const [ready, setReady] = createSignal(false);
  const capabilities = {
    get google() {
      return ready();
    },
    apple: false,
    email: false,
    get ready() {
      return ready();
    },
  };
  renderWithI18n(() => (
    <Device>
      <SyncEngineProvider value={engineAnswering(firstSyncError)}>
        <SignInCapabilitiesProvider value={capabilities}>
          <Probe />
        </SignInCapabilitiesProvider>
      </SyncEngineProvider>
    </Device>
  ));
  return {
    serverConfigArrives: () => {
      setReady(true);
      flush();
    },
  };
}

const shown = () => screen.getByTestId('methods').textContent;

// regression: account-sign-in-method-row-arrives-under-a-ready-list
test('sign-in methods stay loading until the server says which providers it offers', async () => {
  const device = mount(null);
  await waitFor(() => expect(shown()).toBe('loading '));
  device.serverConfigArrives();
  await waitFor(() => expect(shown()).toBe('ready google'));
});

test('a device that could not finish its first sync shows the methods it holds', async () => {
  mount('offline');
  await waitFor(() => expect(shown()).toBe('ready '));
});
