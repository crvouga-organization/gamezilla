import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { DeferredFallback } from '@platform/async-client/deferred-component';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { Observation } from '@platform/ui-evidence-client/testing';
import { Failure } from '@platform/ui-semantic-client/semantic-state';
import {
  NavigationSession,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { createDeferredSpacesClient } from '@product/spaces-client/deferred-sub-client';
import type { GameRegistry } from '@product/spaces-client/game-registry-source';
import { createDeferredGameRegistry } from '@product/spaces-client/games-provider';
import * as leave from '@product/spaces-client/leave-space-modal-provider';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import * as stop from '@product/spaces-client/stop-space-modal-provider';
import { createSpacesClient } from '@product/spaces-client/sub-client';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { Errored } from 'solid-js';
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
    getItem: async () => null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const mutations = {
    query: props.engine.db.query,
    mutate: async () => {
      throw new Error('A stopped space must not be reopened');
    },
    drain: async () => undefined,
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
              <SyncEngineProvider value={props.engine}>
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
  const loadGames = mock(async () => ({ games: [], clients: [] }));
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
  expect(loadGames).not.toHaveBeenCalled();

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
  await waitFor(() => expect(loadGames).toHaveBeenCalledTimes(1));
  expect(fallback).not.toHaveBeenCalled();
  expect(fixture.subscribeQueries).toHaveBeenCalledWith([
    { name: 'spaceByLink', params: { spaceId: SPACE_ID } },
  ]);
  view.unmount();
  expect(fixture.unsubscribe).toHaveBeenCalledTimes(1);
});

function mountDeferredSpace(loadGames: () => Promise<GameRegistry>) {
  const client = createDeferredSpacesClient({
    registry: createDeferredGameRegistry(loadGames),
  });
  const route = client.routes.find((entry) => entry.path === '/space/:id');
  if (route === undefined) throw new Error('The space route is missing');
  const history = memoryHistory();
  history.set({ value: `/space/${SPACE_ID}` });
  const Router = createRouter({
    history,
    routes: [{ path: '/space/:id', component: route.component }],
  });
  return renderWithI18n(() => (
    <RouteProviders engine={stoppedSpaceFixture().engine}>
      <DeferredFallback value={() => <Observation testId="deferred-loading" />}>
        <Router>
          {(shown) => (
            <NavigationSession history="memory">
              <Errored
                fallback={(_error, reset) => (
                  <Failure
                    scope="page"
                    title="Couldn’t open the space"
                    body="Connect to the internet, then try again."
                    retry={{ label: 'Try again', onClick: reset }}
                  />
                )}
              >
                {shown.children}
              </Errored>
            </NavigationSession>
          )}
        </Router>
      </DeferredFallback>
    </RouteProviders>
  ));
}

// regression: opening-a-space-waits-for-every-game
test('a space shows while its games are still downloading', async () => {
  const loadGames = mock(() => new Promise<GameRegistry>(() => undefined));
  const view = mountDeferredSpace(loadGames);
  expect(
    await view.findByRole('heading', { name: 'This space has stopped' })
  ).toBeTruthy();
  await waitFor(() => expect(loadGames).toHaveBeenCalledTimes(1));
  expect(view.queryByTestId('deferred-loading')).toBeNull();
});

test('a space whose games cannot be downloaded offers another try, which downloads them', async () => {
  const loadGames = mock(async () => ({ games: [], clients: [] }));
  loadGames.mockImplementationOnce(() =>
    Promise.reject(new TypeError('Importing a module script failed.'))
  );
  const view = mountDeferredSpace(loadGames);
  fireEvent.click(await view.findByRole('button', { name: 'Try again' }));
  expect(
    await view.findByRole('heading', { name: 'This space has stopped' })
  ).toBeTruthy();
  await waitFor(() => expect(loadGames).toHaveBeenCalledTimes(2));
  expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
});

// regression: stop-and-leave-dialogs-arrive-last
test('a space on screen fetches its leave and stop dialogs beside its games', async () => {
  const leaveLoad = spyOn(leave, 'prefetchLeaveSpaceConfirmModal');
  const stopLoad = spyOn(stop, 'prefetchStopSpaceConfirmModal');
  try {
    const loadGames = mock(() => new Promise<GameRegistry>(() => undefined));
    const view = mountDeferredSpace(loadGames);
    expect(leaveLoad).not.toHaveBeenCalled();
    expect(
      await view.findByRole('heading', { name: 'This space has stopped' })
    ).toBeTruthy();
    await waitFor(() => expect(loadGames).toHaveBeenCalledTimes(1));
    expect(leaveLoad).toHaveBeenCalledTimes(1);
    expect(stopLoad).toHaveBeenCalledTimes(1);
  } finally {
    leaveLoad.mockRestore();
    stopLoad.mockRestore();
  }
});

test('loading every deferred part ahead of time includes the games of a space', async () => {
  const loadGames = mock(async () => ({ games: [], clients: [] }));
  createDeferredSpacesClient({
    registry: createDeferredGameRegistry(loadGames),
  });
  void prefetchDeferred();
  await waitFor(() => expect(loadGames).toHaveBeenCalledTimes(1));
});
