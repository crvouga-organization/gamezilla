import { afterEach, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { AuthIdentity } from '@platform/sign-in-shared/auth-identity';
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
import {
  type SignInMethods,
  useSignInMethods,
} from '@product/auth-client/use-sign-in-methods';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, untrack } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

type Row = Record<string, unknown>;

type LocalData = {
  readonly accounts: readonly Row[];
  readonly lastError: string | null;
  readonly hasSynced: boolean;
  readonly hydrated: boolean;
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
    hydrated: true,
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
        getHydrated: () => data.hydrated,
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

function Probe(props: { readonly capture: (methods: SignInMethods) => void }) {
  const methods = useSignInMethods(() => true);
  untrack(() => props.capture(methods));
  const { view } = methods;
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

function SignedInDevice(props: {
  readonly children: JSX.Element;
  readonly auth: Partial<AuthClientPort>;
  readonly storage: ReturnType<typeof createSecureStorageStore>;
}) {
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
            <SecureStorageStoreProvider value={untrack(() => props.storage)}>
              <AuthClientProvider port={{ ...port, ...props.auth }}>
                {props.children}
              </AuthClientProvider>
            </SecureStorageStoreProvider>
          </ConfigServiceProvider>
        </HttpClientProvider>
      </IdProvider>
    </LoggerProvider>
  );
}

function aliceHasJustSignedIn(
  auth: Partial<AuthClientPort> = {},
  capabilities = { google: true, apple: true, email: false, ready: true }
) {
  let controller: SignInMethods | undefined;
  const keys = createInMemorySecureStorage();
  void keys.setItem(SESSION_TOKEN_KEY, 'session');
  void keys.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, ALICE);
  const storage = createSecureStorageStore(keys);
  const device = localDevice();
  const time = createHarnessClock();
  const [active, setActive] = createSignal(true);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SignedInDevice auth={auth} storage={storage}>
        <SyncEngineProvider value={device.engine}>
          <SignInCapabilitiesProvider value={capabilities}>
            <ScreenActivityContext value={{ active }}>
              <Probe
                capture={(methods) => {
                  controller = methods;
                }}
              />
            </ScreenActivityContext>
          </SignInCapabilitiesProvider>
        </SyncEngineProvider>
      </SignedInDevice>
    </ClockProvider>
  ));
  return {
    controller: () => present(controller, 'mounted Account methods'),
    ready: async () => {
      await storage.hydrate(SESSION_TOKEN_KEY);
      await storage.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
      flush();
    },
    storage,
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

const APPLE: AuthIdentity = {
  provider: 'apple',
  providerUserId: 'apple-user',
  email: 'avery@example.test',
  emailVerified: true,
  isPrivateEmail: false,
  emailForwarding: true,
  name: null,
  linkedAt: '2024-06-01T00:00:00.000Z',
  lastSignInAt: null,
};

test('a requested identity check replaces stale rows until the live account changes', async () => {
  const listIdentities = mock(async () => [APPLE]);
  const device = aliceHasJustSignedIn({ listIdentities });
  await device.ready();
  device.now({ accounts: [PRIMARY, GOOGLE], lastError: 'offline' });
  expect(shown()).toBe('connected: google, may be missing');
  expect(listIdentities).not.toHaveBeenCalled();
  await device.controller().refresh();
  flush();
  expect(shown()).toBe('connected: apple');
  expect(listIdentities).toHaveBeenCalledTimes(1);
  device.now({
    accounts: [PRIMARY, GOOGLE, { provider: 'apple', metadata: {} }],
    lastError: null,
  });
  expect(shown()).toBe('connected: google,apple');
  expect(device.subscribeQuery).not.toHaveBeenCalled();
});

test('offline and hidden Account cannot read identities or apply an old reply', async () => {
  const response = Promise.withResolvers<readonly AuthIdentity[]>();
  const listIdentities = mock(() => response.promise);
  const device = aliceHasJustSignedIn({ listIdentities });
  await device.ready();
  device.now({ accounts: [PRIMARY, GOOGLE], online: false });
  expect(shown()).toBe('connected: google, may be missing');
  await expect(device.controller().refresh()).rejects.toThrow('Offline');
  expect(listIdentities).not.toHaveBeenCalled();
  device.now({ online: true });
  const loading = device.controller().refresh();
  device.setActive(false);
  flush();
  await expect(device.controller().refresh()).rejects.toThrow(
    'No active account'
  );
  response.resolve([APPLE]);
  await expect(loading).rejects.toThrow('Account changed while checking');
  device.setActive(true);
  flush();
  expect(shown()).toBe('connected: google');
  expect(listIdentities).toHaveBeenCalledTimes(1);
});

test('a late identity read cannot replace the next session’s methods', async () => {
  const response = Promise.withResolvers<readonly AuthIdentity[]>();
  const device = aliceHasJustSignedIn({
    listIdentities: () => response.promise,
  });
  await device.ready();
  device.now({ accounts: [PRIMARY, GOOGLE] });
  const read = device.controller().refresh();
  device.storage.setValue(SESSION_TOKEN_KEY, 'next session');
  flush();
  response.resolve([APPLE]);
  await expect(read).rejects.toThrow('Account changed while checking');
  flush();
  expect(shown()).toBe('connected: google');
});

test('a list check can show the linked provider without enabling others before config arrives', async () => {
  const device = aliceHasJustSignedIn(
    { listIdentities: async () => [APPLE] },
    { google: true, apple: false, email: false, ready: false }
  );
  await device.ready();
  device.now({ accounts: [], lastError: 'missing configuration' });
  await device.controller().refresh();
  flush();
  expect(device.controller().view().providers).toEqual(['apple']);
  expect(device.controller().view().passkeysOffered).toBe(false);
  expect(shown()).toBe('connected: apple');
  device.now({ online: false });
  expect(shown()).toBe('connected: none, may be missing');
});

test('viewing a signed-in Account waits for Connect before requesting a provider link', async () => {
  const prepareLink = mock(async () => {});
  const linkProvider = mock<AuthClientPort['linkProvider']>(async () => {});
  const device = aliceHasJustSignedIn({ prepareLink, linkProvider });
  await device.ready();
  device.now({ accounts: [PRIMARY, GOOGLE] });
  expect(shown()).toBe('connected: google');
  expect(prepareLink).not.toHaveBeenCalled();
  expect(linkProvider).not.toHaveBeenCalled();

  await device.controller().connect('apple');
  expect(linkProvider.mock.calls).toEqual([['apple']]);
});

test('the Account controller preserves a typed provider refusal for the selected row', async () => {
  const refusal = new AuthFlowError('provider_already_linked');
  const linkProvider = mock(async () => {
    throw refusal;
  });
  const device = aliceHasJustSignedIn({ linkProvider });
  device.now({ accounts: [PRIMARY, GOOGLE] });
  await expect(device.controller().connect('apple')).rejects.toBe(refusal);
  expect(linkProvider).toHaveBeenCalledTimes(1);
  expect(linkProvider).toHaveBeenCalledWith('apple');
});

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

test('an offline device can recover even if the local identity read has not finished', () => {
  const device = aliceHasJustSignedIn();
  device.now({ hydrated: false, online: false });
  expect(shown()).toBe('connected: none, may be missing');
  device.now({ hydrated: true, online: true, accounts: [PRIMARY, GOOGLE] });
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
