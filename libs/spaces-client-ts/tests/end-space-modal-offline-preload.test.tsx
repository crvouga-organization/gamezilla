import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { createDeferredGameRegistry } from '@libs/spaces-client-ts/games-provider';
import * as leave from '@libs/spaces-client-ts/leave-space-modal-provider';
import { SpaceOpenRoomsStoreProvider } from '@libs/spaces-client-ts/space-open-rooms-store';
import * as stop from '@libs/spaces-client-ts/stop-space-modal-provider';
import { createSpacesClient } from '@libs/spaces-client-ts/sub-client';
import { DeferredFallback } from '@pkgs/async-root-client-ts/deferred-component';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import {
  NavigationSession,
  TaskContext,
} from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import {
  answeredEmpty,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

test('closed leave and stop dialogs mount without opening space data subscriptions', () => {
  const screen = render(() => (
    <stop.StopSpaceModalProvider>
      <leave.LeaveSpaceModalProvider>
        <Observation testId="app">Ready</Observation>
      </leave.LeaveSpaceModalProvider>
    </stop.StopSpaceModalProvider>
  ));
  expect(screen.getByTestId('app').textContent).toBe('Ready');
});

test('only offline prefetch loads the leave and stop dialogs when entering a space', async () => {
  const leaveLoad = spyOn(leave, 'prefetchLeaveSpaceConfirmModal');
  const stopLoad = spyOn(stop, 'prefetchStopSpaceConfirmModal');
  try {
    const client = createSpacesClient({ registry: { games: [], clients: [] } });
    const screen = client.routes.find(
      (r) => r.path === '/space/:id'
    )?.component;
    if (
      !screen ||
      !('preload' in screen) ||
      typeof screen.preload !== 'function'
    )
      throw new Error('The space route must be preloadable');
    await screen.preload();
    expect(leaveLoad).not.toHaveBeenCalled();
    expect(stopLoad).not.toHaveBeenCalled();
    await client.prefetch?.();
    expect(leaveLoad).toHaveBeenCalledTimes(1);
    expect(stopLoad).toHaveBeenCalledTimes(1);
  } finally {
    leaveLoad.mockRestore();
    stopLoad.mockRestore();
  }
});

const SPACE_ID = '33333333-3333-4333-8333-333333333333';

function stoppedSpaceFixture() {
  const unsubscribe = mock(() => undefined);
  const subscribeQueries = mock<SyncEngine['subscribeQueries']>(() => ({
    ready: Promise.resolve(true),
    unsubscribe,
  }));
  const row = {
    id: SPACE_ID,
    title: 'Friday game night',
    host_member_id: null,
    host_account_id: null,
    stopped_at: '2026-06-01T00:00:00.000Z',
    deleted_at: null,
    is_open: 0,
    is_member: 0,
  };
  const engine = syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () => (/\bFROM\s+spaces\b/.test(query.sql) ? [row] : []),
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQueries,
  });
  return { engine, subscribeQueries, unsubscribe };
}

function RouteProviders(props: {
  readonly engine: SyncEngine;
  readonly children: JSX.Element;
}): JSX.Element {
  const { clock, timers } = createHarnessClock();
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(null),
    setItem: () => Promise.resolve(undefined),
    deleteItem: () => Promise.resolve(undefined),
  });
  const mutations = {
    query: untrack(() => props.engine.db.query),
    mutate: () =>
      Promise.reject(new Error('A stopped space must not be reopened')),
    drain: () => Promise.resolve(undefined),
  };
  return (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <IdProvider
          createId={() => '22222222-2222-4222-8222-222222222222'}
          random={() => 0.5}
        >
          <SecureStorageStoreProvider value={store}>
            <ModerationProvider rules={shippedModerationRules()}>
              <SyncEngineProvider value={untrack(() => props.engine)}>
                <MutationClientContext value={mutations}>
                  <SpaceOpenRoomsStoreProvider>
                    {props.children}
                  </SpaceOpenRoomsStoreProvider>
                </MutationClientContext>
              </SyncEngineProvider>
            </ModerationProvider>
          </SecureStorageStoreProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  );
}

test('spaces sub-client prefetch stays lightweight while /space/:id still preloads on demand', async () => {
  const loadGames = mock(() => Promise.resolve({ games: [], clients: [] }));
  const client = createSpacesClient({
    registry: createDeferredGameRegistry(loadGames),
  });
  await client.prefetch?.();
  expect(loadGames).not.toHaveBeenCalled();
  const route = client.routes.find((entry) => entry.path === '/space/:id');
  expect(route).toBeDefined();
  const SpaceRoute = route?.component;
  expect(SpaceRoute).toBeDefined();
  if (
    !SpaceRoute ||
    !('preload' in SpaceRoute) ||
    typeof SpaceRoute.preload !== 'function'
  ) {
    throw new Error('The space route must be preloadable');
  }
  await SpaceRoute.preload();
  expect(loadGames).toHaveBeenCalledTimes(1);

  const fixture = stoppedSpaceFixture();
  const history = memoryHistory();
  history.set({ value: `/space/${SPACE_ID}` });
  const Router = createRouter({
    history,
    routes: [{ path: '/space/:id', component: SpaceRoute }],
  });
  const fallback = mock(() => <Observation testId="deferred-loading" />);
  const view = renderWithI18n(() => (
    <RouteProviders engine={fixture.engine}>
      <DeferredFallback value={fallback}>
        <Router>
          {(route) => (
            <NavigationSession history="memory">
              {route.children}
            </NavigationSession>
          )}
        </Router>
      </DeferredFallback>
    </RouteProviders>
  ));
  expect(
    view.getByRole('heading', { name: 'This space has stopped' })
  ).toBeTruthy();
  expect(view.container.textContent).toContain('Friday game night');
  expect(fallback).not.toHaveBeenCalled();
  expect(fixture.subscribeQueries).toHaveBeenCalledWith([
    { name: 'spaceByLink', params: { spaceId: SPACE_ID } },
  ]);
  view.unmount();
  expect(fixture.unsubscribe).toHaveBeenCalledTimes(1);
});
