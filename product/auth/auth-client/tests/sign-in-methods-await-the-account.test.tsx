import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import { useSignInMethods } from '@product/auth-client/use-sign-in-methods';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

type Row = Record<string, unknown>;

type LocalData = {
  readonly accounts: readonly Row[];
  readonly lastError: string | null;
  readonly hasSynced: boolean;
  readonly online: boolean;
};

const ALICE = '5a59aace-737d-4a8b-a4c4-b5ff90ca743e';
const JUST_CREATED = { provider: 'better-auth', metadata: {} };
const PRIMARY = {
  provider: 'better-auth',
  metadata: { email: 'alice@example.test' },
};
const GOOGLE = {
  provider: 'google',
  metadata: { email: 'alice@example.test', emailVerified: true },
};

function localDevice() {
  let data: LocalData = {
    accounts: [],
    lastError: null,
    hasSynced: false,
    online: true,
  };
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const status = () => ({
    ...INITIAL_SYNC_STATUS,
    hasEverSynced: true,
    hasSynced: data.hasSynced,
    online: data.online,
    lastError: data.lastError,
  });
  const unsubscribe = mock(() => {});
  const subscribeQuery = mock<SyncEngine['subscribeQuery']>(() => ({
    waitForFirstSync: async () => undefined,
    unsubscribe,
  }));
  const engine = Object.assign(
    syncEngineDouble({
      subscribeQuery,
      status: {
        getSnapshot: status,
        subscribe: (listener) => subscribe(() => listener(status())),
      },
    }),
    {
      watch: (query: Sql<Row>) => ({
        getSnapshot: () =>
          query.sql.includes('auth_external_accounts') ? data.accounts : [],
        getHydrated: () => true,
        subscribe,
      }),
    }
  );
  return {
    engine,
    subscribeQuery,
    unsubscribe,
    now: (next: Partial<LocalData>) => {
      data = { ...data, ...next };
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function Probe() {
  const { view } = useSignInMethods(() => true);
  const connected = () => view().identities.map((row) => row.provider);
  return (
    <Observation testId="methods">
      {view().status === 'loading'
        ? 'checking'
        : `connected: ${connected().join() || 'none'}`}
      {view().syncFailed ? ', may be missing' : ''}
    </Observation>
  );
}

function SignedInDevice(props: { readonly children: JSX.Element }) {
  const keys = createInMemorySecureStorage();
  void keys.setItem(SESSION_TOKEN_KEY, 'session');
  void keys.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, ALICE);
  const port = authClientPortDouble({
    provider: 'better-auth',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
  });
  return (
    <LoggerProvider value={createNoopLogger()}>
      <IdProvider createId={() => 'device'} random={() => 0}>
        <HttpClientProvider value={{ fetch }}>
          <ConfigServiceProvider
            value={{ getApiUrl: () => 'https://api.test' }}
          >
            <SecureStorageStoreProvider value={createSecureStorageStore(keys)}>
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

function aliceHasJustSignedIn() {
  const device = localDevice();
  const time = createHarnessClock();
  const [active, setActive] = createSignal(true);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SignedInDevice>
        <SyncEngineProvider value={device.engine}>
          <SignInCapabilitiesProvider
            value={{ google: true, apple: true, email: false, ready: true }}
          >
            <ScreenActivityContext value={{ active }}>
              <Probe />
            </ScreenActivityContext>
          </SignInCapabilitiesProvider>
        </SyncEngineProvider>
      </SignedInDevice>
    </ClockProvider>
  ));
  return {
    now: device.now,
    subscribeQuery: device.subscribeQuery,
    unsubscribe: device.unsubscribe,
    setActive,
    wait: (ms: number) => {
      time.clock.advance(ms);
      flush();
    },
  };
}

const shown = () => screen.getByTestId('methods').textContent;

test('cached methods follow the session list without a second request when Account becomes visible', () => {
  const device = aliceHasJustSignedIn();
  device.now({ accounts: [PRIMARY, GOOGLE] });
  expect(device.subscribeQuery).not.toHaveBeenCalled();
  device.setActive(false);
  device.now({ hasSynced: true });
  expect(device.subscribeQuery).not.toHaveBeenCalled();
  device.now({ online: false });
  device.setActive(true);
  flush();
  expect(device.subscribeQuery).not.toHaveBeenCalled();
  device.now({ online: true });
  expect(shown()).toBe('connected: google');
  const apple = { provider: 'apple', metadata: {} };
  device.now({ accounts: [PRIMARY, GOOGLE, apple] });
  expect(shown()).toBe('connected: google,apple');
  device.wait(20_000);
  expect(device.subscribeQuery).not.toHaveBeenCalled();
  device.setActive(false);
  flush();
  expect(device.unsubscribe).not.toHaveBeenCalled();
});

// regression: account-says-the-method-you-signed-in-with-is-not-connected
test('an account that has not arrived on this device yet is still being checked', async () => {
  const device = aliceHasJustSignedIn();
  await waitFor(() => expect(shown()).toBe('checking'));
  device.now({ accounts: [JUST_CREATED] });
  expect(shown()).toBe('checking');
  device.now({ accounts: [PRIMARY, GOOGLE] });
  expect(shown()).toBe('connected: google');
});

test('an account that arrives without a sign-in method says so', async () => {
  const device = aliceHasJustSignedIn();
  await waitFor(() => expect(shown()).toBe('checking'));
  device.now({ accounts: [PRIMARY] });
  expect(shown()).toBe('connected: none');
});

test('a device that cannot reach the server stops checking and says methods may be missing', async () => {
  const device = aliceHasJustSignedIn();
  await waitFor(() => expect(shown()).toBe('checking'));
  device.now({ lastError: 'offline' });
  expect(shown()).toBe('connected: none, may be missing');
  device.now({ accounts: [PRIMARY, GOOGLE], lastError: null });
  expect(shown()).toBe('connected: google');
});

// regression: account-keeps-checking-sign-in-methods
test('an account that stays away for ten seconds is said to be incomplete instead of checked for good', async () => {
  const device = aliceHasJustSignedIn();
  await waitFor(() => expect(shown()).toBe('checking'));
  device.wait(5_000);
  device.now({ accounts: [JUST_CREATED] });
  device.wait(4_999);
  expect(shown()).toBe('checking');
  device.wait(1);
  expect(shown()).toBe('connected: none, may be missing');
  device.now({ accounts: [PRIMARY, GOOGLE] });
  expect(shown()).toBe('connected: google');
});
