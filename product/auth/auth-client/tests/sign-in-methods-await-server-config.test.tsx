import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionStore,
} from '@platform/sign-in-shared/auth-session-state';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  SignInCapabilitiesProvider,
  useServerSignInMethods,
} from '@product/auth-client/sign-in-capabilities-context';
import { useSignInMethods } from '@product/auth-client/use-sign-in-methods';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

const idleSession: AuthSessionStore = {
  getSnapshot: () => AUTH_SESSION_INITIAL,
  subscribe: () => () => undefined,
  refresh: async () => undefined,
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
  const time = createHarnessClock();
  return (
    <LoggerProvider value={createNoopLogger()}>
      <IdProvider createId={() => 'device'} random={() => 0}>
        <HttpClientProvider value={{ fetch }}>
          <ConfigServiceProvider
            value={{ getApiUrl: () => 'https://api.test' }}
          >
            <SecureStorageStoreProvider value={storage}>
              <AuthClientProvider port={port}>
                <ClockProvider clock={time.clock} timers={time.timers}>
                  {props.children}
                </ClockProvider>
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
  const asked = { times: 0 };
  const capabilities = {
    askServer: () => {
      asked.times += 1;
    },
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
    asked,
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

test('a screen that offers ways to sign in asks the server which ones there are', async () => {
  const device = mount(null);
  await waitFor(() => expect(device.asked.times).toBe(1));
});

test('a closed sign-in dialog leaves the server alone until it opens', () => {
  const [open, setOpen] = createSignal(false);
  let asked = 0;
  function Dialog() {
    useServerSignInMethods(open);
    return null;
  }
  renderWithI18n(() => (
    <SignInCapabilitiesProvider
      value={{
        google: true,
        apple: false,
        email: false,
        ready: true,
        askServer: () => {
          asked += 1;
        },
      }}
    >
      <Dialog />
    </SignInCapabilitiesProvider>
  ));
  flush();
  expect(asked).toBe(0);
  setOpen(true);
  flush();
  expect(asked).toBe(1);
});
