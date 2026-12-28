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
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AccountSyncErrorNotice } from '@product/auth-client/account-sync-error-notice';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import { SignInMethodsSection } from '@product/auth-client/sign-in-methods-section';
import { useSignInMethods } from '@product/auth-client/use-sign-in-methods';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

const ADDRESS = 'alice@example.test';

function linkedAccountsOnDevice() {
  let rows: readonly Record<string, unknown>[] = [];
  const listeners = new Set<() => void>();
  return {
    watch: () => ({
      getSnapshot: () => rows,
      getHydrated: () => true,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }),
    updated: (next: readonly Record<string, unknown>[]) => {
      rows = next;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function SignedInPersonsMethods() {
  const methods = useSignInMethods(() => true);
  return (
    <>
      <SignInMethodsSection
        methods={methods.view()}
        removing={methods.removing()}
        onConnect={methods.connect}
        onRemove={methods.remove}
        onCancelRemove={methods.cancelRemove}
        onConfirmRemove={methods.confirmRemove}
      />
      <AccountSyncErrorNotice failed={methods.view().syncFailed}>
        Methods may be missing
      </AccountSyncErrorNotice>
    </>
  );
}

function Device(props: { readonly children: JSX.Element }): JSX.Element {
  const port = authClientPortDouble({
    provider: 'better-auth',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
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

function openAccountAfterSigningIn() {
  const time = createHarnessClock();
  const accounts = linkedAccountsOnDevice();
  const engine = syncEngineDouble({
    watch: accounts.watch,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, hasEverSynced: true }),
      subscribe: () => () => undefined,
    },
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 757 }}>
        <Device>
          <SyncEngineProvider value={engine}>
            <SignInCapabilitiesProvider
              value={{ google: true, apple: true, email: false, ready: true }}
            >
              <SignedInPersonsMethods />
            </SignInCapabilitiesProvider>
          </SyncEngineProvider>
        </Device>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return {
    accounts,
    pass: (ms: number) => {
      time.clock.advance(ms);
      flush();
    },
  };
}

// regression: connected-method-shown-as-not-connected
test('a person who signed in with Google is never told that Google is not connected', () => {
  const { accounts } = openAccountAfterSigningIn();
  expect(screen.getAllByText('Checking…')).toHaveLength(2);
  expect(screen.queryByText('Not connected')).toBeNull();
  expect(screen.queryByText('Connect')).toBeNull();
  accounts.updated([
    { provider: 'google', metadata: JSON.stringify({ email: ADDRESS }) },
  ]);
  expect(screen.getByText(ADDRESS)).toBeTruthy();
  expect(screen.getAllByText('Not connected')).toHaveLength(1);
  expect(screen.queryByText('Checking…')).toBeNull();
});

test('methods that stay away for ten seconds are said to be missing, whatever else arrives', () => {
  const { accounts, pass } = openAccountAfterSigningIn();
  pass(6_000);
  accounts.updated([]);
  expect(screen.queryByText('Methods may be missing')).toBeNull();
  pass(4_000);
  expect(screen.getByText('Methods may be missing')).toBeTruthy();
  expect(screen.queryByText('Checking…')).toBeNull();
  accounts.updated([
    { provider: 'google', metadata: JSON.stringify({ email: ADDRESS }) },
  ]);
  expect(screen.getByText(ADDRESS)).toBeTruthy();
  expect(screen.queryByText('Methods may be missing')).toBeNull();
});
