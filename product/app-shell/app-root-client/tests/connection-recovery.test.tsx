import { afterEach, expect, mock, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createInMemoryNetworkStatePort,
  networkStateNone,
  networkStateWifi,
} from '@platform/device-shared/network-state';
import { createHealthOriginAvailability } from '@platform/http-client-shared/origin-availability';
import { OriginAvailabilityProvider } from '@platform/http-context-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { DevicePortsProvider } from '@product/app-root-client/device-ports-context';
import MoreTroubleshootingScreen from '@product/app-root-client/more-troubleshooting';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { OfflinePreferenceProvider } from '@product/app-root-client/offline-preference';
import { PerfHudPreferenceProvider } from '@product/app-root-client/perf-hud-preference';
import { SyncScreen } from '@product/app-root-client/sync-screen';
import {
  SyncStatusLiveBridge,
  SyncStatusRoot,
} from '@product/app-root-client/sync-status-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { type Component, flush } from 'solid-js';
import { silentOfflineLogger } from './offline-test-logger';
import { renderChrome } from './render-chrome';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

const previousSession = {
  ...INITIAL_SYNC_STATUS,
  connection: 'connected',
  hasSynced: true,
  hasEverSynced: true,
  lastSyncedAtMs: 1_700_000_000_000,
} as const;

async function openConnection(Screen: Component = MoreTroubleshootingScreen) {
  const { clock, timers } = createHarnessClock();
  const network = createInMemoryNetworkStatePort();
  const kv = new KvImplInMemory();
  const preference = createOfflineNetworkController(kv, silentOfflineLogger);
  await preference.ready();
  const fetch = mock(async () => new Response(null, { status: 503 }));
  const origin = createHealthOriginAvailability({
    clock,
    timers,
    healthUrl: 'https://example.test/health',
    fetch,
  });
  origin.noteSuccess();
  origin.start();
  const router = {
    push: mock(),
    replace: mock(),
    back: mock(),
    canGoBack: () => false,
  };
  renderChrome(() => (
    <TaskSession scope="application" destination={router}>
      <KvProvider value={kv}>
        <PerfHudPreferenceProvider>
          <DevicePortsProvider
            network={network}
            devMenu={{ registerItems: async () => undefined }}
          >
            <OfflinePreferenceProvider controller={preference}>
              <OriginAvailabilityProvider value={origin}>
                <SyncStatusRoot>
                  <SyncStatusLiveBridge status={() => previousSession}>
                    <Screen />
                  </SyncStatusLiveBridge>
                </SyncStatusRoot>
              </OriginAvailabilityProvider>
            </OfflinePreferenceProvider>
          </DevicePortsProvider>
        </PerfHudPreferenceProvider>
      </KvProvider>
    </TaskSession>
  ));
  return { fetch, network, origin };
}

test('the first failed health check outweighs an earlier connected sync session', async () => {
  const { fetch, origin } = await openConnection();
  const check = screen.getByTestId('connection-check-again');
  expect(screen.getByTestId('connection-state-connected')).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(check);
  const answer = await screen.findByTestId('toast');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(origin.getSnapshot().phase).toBe('unavailable');
  expect(answer.textContent).toContain('Can’t reach');
  expect(screen.queryByTestId('connection-state-connected')).toBeNull();
  expect(screen.getByTestId('connection-state-missing').textContent).toContain(
    'This device is online'
  );
  expect(screen.getByText(/2023/)).toBeTruthy();

  fetch.mockResolvedValueOnce(Response.json({ status: 'ok' }));
  fireEvent.click(check);
  expect(
    await screen.findByText('Connected', { selector: '[role="status"]' })
  ).toBeTruthy();
  expect((await screen.findByTestId('toast')).textContent).toContain(
    'Connected'
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('an offline device supersedes a pending check and clears its answer on recovery', async () => {
  const { fetch, network } = await openConnection();
  const reply = Promise.withResolvers<Response>();
  fetch.mockImplementationOnce(() => reply.promise);
  const check = screen.getByTestId('connection-check-again');
  fireEvent.click(check);
  network.emit(networkStateNone());
  flush();
  reply.resolve(Response.json({ status: 'ok' }));
  expect((await screen.findByTestId('toast')).textContent).toContain(
    'This device is offline'
  );
  expect(screen.queryByTestId('connection-state-connected')).toBeNull();
  fireEvent.click(check);
  expect(fetch).toHaveBeenCalledTimes(1);
  network.emit(networkStateWifi());
  flush();
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('Sync reads device and service independently even if its engine still reports the last good session', async () => {
  const refresh = mock(async () => undefined);
  const engine = syncEngineDouble({
    status: {
      getSnapshot: () => previousSession,
      subscribe: () => () => undefined,
    },
    refreshQueries: refresh,
    unheardRefusals: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
  });
  const { fetch, network, origin } = await openConnection(() => (
    <SyncEngineProvider value={engine}>
      <SyncScreen />
    </SyncEngineProvider>
  ));
  expect(fetch).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
  await origin.refresh();
  flush();
  expect(screen.getByTestId('sync-server').textContent).toContain(
    'Unavailable'
  );
  expect(screen.getByTestId('sync-online').textContent).toContain('Yes');
  fireEvent.click(screen.getByTestId('sync-retry'));
  const answer = await screen.findByTestId('toast');
  expect(answer.textContent).toContain('Can’t reach');
  expect(refresh).toHaveBeenCalledTimes(1);
  network.emit(networkStateNone());
  flush();
  expect(screen.getByTestId('sync-online').textContent).toContain('No');
  expect(screen.getByTestId('sync-server').textContent).toContain(
    'Disconnected'
  );
  expect(screen.queryByTestId('toast')).toBeNull();
  fireEvent.click(screen.getByTestId('sync-retry'));
  expect((await screen.findByTestId('toast')).textContent).toContain(
    'This device is offline'
  );
  expect(refresh).toHaveBeenCalledTimes(1);
});
