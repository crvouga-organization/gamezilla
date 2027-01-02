import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  AppLifecycleProvider,
  ClipboardProvider,
} from '@platform/device-client/solid';
import { createRecordingClipboard } from '@platform/device-shared/clipboard';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
  type SyncStatusListener,
} from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProvider } from '@product/auth-client/auth-modals-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import { AccountDevicesScreen } from '@product/auth-devices-client/account-devices-screen';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

function deviceReads() {
  let status: SyncEngineStatus = {
    ...INITIAL_SYNC_STATUS,
    lastError: 'unavailable',
    online: false,
  };
  const listeners = new Set<SyncStatusListener>();
  const stop = mock((_name: string) => {});
  const read = mock<SyncEngine['subscribeQuery']>((name) => ({
    waitForFirstSync: async () => undefined,
    unsubscribe: () => stop(name),
  }));
  const refreshAll = mock(async () => {});
  const engine = syncEngineDouble({
    subscribeQuery: read,
    refreshQueries: refreshAll,
    status: {
      getSnapshot: () => status,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => {},
    }),
  });
  const synced = () => {
    status = {
      ...status,
      online: true,
      hasEverSynced: true,
      hasSynced: true,
      lastError: null,
    };
    for (const notify of listeners) notify(status);
    flush();
  };
  return { read, stop, refreshAll, engine, synced };
}

const ignore = () => undefined;
const router = {
  push: ignore,
  replace: ignore,
  back: ignore,
  canGoBack: () => false,
};

function openDevices() {
  const time = createHarnessClock();
  const storage = createSecureStorageStore(createInMemorySecureStorage());
  storage.setValue(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
  storage.setValue(
    LAST_LOCAL_ACCOUNT_ID_KEY,
    '22222222-2222-4222-8222-222222222222'
  );
  storage.setValue(SESSION_TOKEN_KEY, 'session');
  const read = deviceReads();
  const { lifecycle, setOnline } = createControllableLifecycle();
  const [active, setActive] = createSignal(true);
  const port = authClientPortDouble({
    provider: 'test',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      refresh: async () => undefined,
      subscribe: () => ignore,
    },
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <LoggerProvider value={createNoopLogger()}>
        <SecureStorageStoreProvider value={storage}>
          <ConfigServiceProvider
            value={{ getApiUrl: () => 'https://api.test' }}
          >
            <AppLifecycleProvider value={lifecycle}>
              <ClipboardProvider value={createRecordingClipboard()}>
                <SyncEngineProvider value={read.engine}>
                  <IdProvider
                    createId={() => '33333333-3333-4333-8333-333333333333'}
                    random={() => 0.5}
                  >
                    <AuthClientProvider port={port}>
                      <AuthModalsProvider>
                        <ScreenActivityContext value={{ active }}>
                          <TaskContext
                            viewport={{ width: 320, height: 568 }}
                            destination={router}
                          >
                            <AccountDevicesScreen />
                          </TaskContext>
                        </ScreenActivityContext>
                      </AuthModalsProvider>
                    </AuthClientProvider>
                  </IdProvider>
                </SyncEngineProvider>
              </ClipboardProvider>
            </AppLifecycleProvider>
          </ConfigServiceProvider>
        </SecureStorageStoreProvider>
      </LoggerProvider>
    </ClockProvider>
  ));
  return { ...read, setOnline, setActive };
}

test('a failed first server contact can request just the two visible device lists while the device itself is online', () => {
  const view = openDevices();
  expect(view.read).toHaveBeenCalledTimes(2);
  const refresh = screen.getByRole('button', { name: 'Refresh devices' });
  fireEvent.click(refresh);
  expect(view.read.mock.calls.slice(2)).toEqual([
    ['ownDevices', {}, { asksAgain: true }],
    ['ownAccountDevices', {}, { asksAgain: true }],
  ]);
  expect(view.stop).toHaveBeenCalledTimes(2);
  expect(view.refreshAll).not.toHaveBeenCalled();
  view.synced();
  expect(screen.queryByRole('button', { name: 'Refresh devices' })).toBeNull();
  view.setActive(false);
  flush();
  expect(view.stop).toHaveBeenCalledTimes(4);
});

test('a disconnected device waits for reconnection and releases its visible queries', () => {
  const view = openDevices();
  view.setOnline(false);
  flush();
  expect(view.stop).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Refresh devices' })).toBeNull();
  expect(screen.getByText(/check again when you reconnect/i)).toBeTruthy();
  view.setOnline(true);
  flush();
  expect(view.read).toHaveBeenCalledTimes(4);
  expect(view.refreshAll).not.toHaveBeenCalled();
});
