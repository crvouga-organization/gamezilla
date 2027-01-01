import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import AccountDevicesRoute from '@product/app-root-client/account-devices';
import { AppInfrastructureProvider } from '@product/app-root-client/app-infrastructure-provider';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProvider } from '@product/auth-client/auth-modals-provider';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { clientEnvDouble } from './client-env-double';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

const router = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function deviceQueries() {
  const unsubscribe = mock((_name: string) => {});
  const subscribeQuery = mock<SyncEngine['subscribeQuery']>((name) => ({
    waitForFirstSync: async () => undefined,
    unsubscribe: () => unsubscribe(name),
  }));
  const engine = syncEngineDouble({
    subscribeQuery,
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => {},
    }),
  });
  return { engine, subscribeQuery, unsubscribe };
}

function openDevices(signedIn: boolean) {
  const demand = createServerDemand();
  const { lifecycle, setOnline, setForeground } = createControllableLifecycle();
  const env = clientEnvDouble({ serverDemand: demand, lifecycle });
  const store = env.secureStorage;
  store.setValue(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
  store.setValue(
    LAST_LOCAL_ACCOUNT_ID_KEY,
    '22222222-2222-4222-8222-222222222222'
  );
  const session = (signed: boolean) => {
    if (signed) demand.need('session');
    store.setValue(SESSION_TOKEN_KEY, signed ? 'test-session' : null);
  };
  session(signedIn);
  const [active, setActive] = createSignal(true);
  const { engine, subscribeQuery, unsubscribe } = deviceQueries();
  const pool = createAppSyncEnginePool({ loadMutations: async () => ({}) });
  const { unmount } = renderWithI18n(() => (
    <ClientEnvProvider env={env} syncEnginePool={pool}>
      <AppInfrastructureProvider>
        <SyncEngineProvider value={engine}>
          <AuthClientProvider port={authClientPortDouble()}>
            <AuthModalsProvider>
              <ScreenActivityContext value={{ active }}>
                <TaskContext
                  viewport={{ width: 390, height: 844 }}
                  destination={router}
                >
                  <AccountDevicesRoute />
                </TaskContext>
              </ScreenActivityContext>
            </AuthModalsProvider>
          </AuthClientProvider>
        </SyncEngineProvider>
      </AppInfrastructureProvider>
    </ClientEnvProvider>
  ));
  return {
    demand,
    subscribeQuery,
    unsubscribe,
    session,
    setActive,
    setOnline,
    setForeground,
    unmount,
  };
}

test('Devices refreshes both lists on entry and keeps them live only while visible', () => {
  const view = openDevices(true);
  expect(view.subscribeQuery.mock.calls).toEqual([
    ['ownDevices', {}, { asksAgain: true }],
    ['ownAccountDevices', {}, { asksAgain: true }],
  ]);
  expect(view.demand.needsLiveSocket()).toBe(true);
  view.setActive(false);
  flush();
  expect(view.unsubscribe.mock.calls).toEqual([
    ['ownDevices'],
    ['ownAccountDevices'],
  ]);
  expect(view.demand.needsLiveSocket()).toBe(false);
  view.setActive(true);
  flush();
  expect(view.subscribeQuery).toHaveBeenCalledTimes(4);
  expect(view.demand.needsLiveSocket()).toBe(true);
  const releaseOther = view.demand.holdLiveSocket('another-screen');
  view.unmount();
  expect(view.unsubscribe).toHaveBeenCalledTimes(4);
  expect(view.demand.needsLiveSocket()).toBe(true);
  releaseOther();
  expect(view.demand.needsLiveSocket()).toBe(false);
});

test('Devices asks again after reconnecting and returning to the foreground', () => {
  const view = openDevices(true);
  view.setOnline(false);
  flush();
  expect(view.unsubscribe).toHaveBeenCalledTimes(2);
  expect(view.demand.needsLiveSocket()).toBe(false);
  view.setOnline(true);
  flush();
  expect(view.subscribeQuery).toHaveBeenCalledTimes(4);
  view.setForeground(false);
  flush();
  expect(view.unsubscribe).toHaveBeenCalledTimes(4);
  expect(view.demand.needsLiveSocket()).toBe(false);
  view.setOnline(false);
  view.setOnline(true);
  flush();
  expect(view.subscribeQuery).toHaveBeenCalledTimes(4);
  view.setForeground(true);
  flush();
  expect(view.subscribeQuery).toHaveBeenCalledTimes(6);
  expect(view.demand.needsLiveSocket()).toBe(true);
});

test('a guest on Devices makes no requests, and signing out releases the live lists', () => {
  const view = openDevices(false);
  expect(view.demand.isNeeded()).toBe(false);
  expect(view.demand.needsLiveSocket()).toBe(false);
  expect(view.subscribeQuery).not.toHaveBeenCalled();
  view.session(true);
  flush();
  expect(view.subscribeQuery).toHaveBeenCalledTimes(2);
  expect(view.demand.needsLiveSocket()).toBe(true);
  view.session(false);
  flush();
  expect(view.unsubscribe).toHaveBeenCalledTimes(2);
  expect(view.demand.needsLiveSocket()).toBe(false);
});
