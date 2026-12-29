import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  AppLifecycleProvider,
  type AppLifecycleProviderProps,
} from '@platform/device-client/solid';
import type { HttpClient } from '@platform/http-client-shared/types';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createLogger } from '@platform/logger-shared/logger';
import { readable } from '@platform/room-client/room-client';
import type { ClientTransport } from '@platform/room-shared/transport';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  NavigationSession,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  ActiveSpaceBody,
  HOST_SYNC_GRACE_MS,
} from '@product/spaces-client/active-space-body';
import { AppGamesProvider } from '@product/spaces-client/games-provider';
import { RoomTransportFactoryProvider } from '@product/spaces-client/room-transport-factory';
import { SpaceManagementProvider } from '@product/spaces-client/space-management-context';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { type Accessor, createEffect, createSignal, flush } from 'solid-js';
import { openSpaceRoom } from './open-space-room';
import { stubAuthPort } from './stub-auth-port';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const SPACE_ID = '44444444-4444-4444-8444-444444444444';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_MEMBER_ID = '99999999-9999-4999-8999-999999999999';
const PICK_KEY = `space.game-browse.${USER_ID}.${SPACE_ID}`;

const ALWAYS_ON_LIFECYCLE: AppLifecycleProviderProps['value'] = {
  isForeground: () => true,
  isOnline: () => true,
  subscribe: () => () => undefined,
};

function stubTransport(): ClientTransport {
  return {
    isConnected: false,
    connect: () => undefined,
    sendJson: () => undefined,
    subscribe: () => () => undefined,
    onHandlers: () => () => undefined,
    destroy: () => undefined,
  };
}

const stubHttp: HttpClient = {
  fetch: async () => new Response(null, { status: 204 }),
};

const stubMutationClient: MutationClient = {
  query: async () => [],
  mutate: async () => ({ ok: true, mutationId: 'm-1' }),
  drain: async () => undefined,
};

async function hydratedStorage(
  pick: string | null
): Promise<SecureStorageStore> {
  const storage = new SecureStorageStore({
    getItem: (key) => {
      if (key === LAST_LOCAL_ACCOUNT_ID_KEY) return Promise.resolve(USER_ID);
      if (key === DEVICE_ID_KEY) return Promise.resolve(DEVICE_ID);
      if (key === PICK_KEY) return Promise.resolve(pick);
      return Promise.resolve(null);
    },
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  await storage.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  await storage.hydrate(DEVICE_ID_KEY);
  await storage.hydrate(PICK_KEY);
  return storage;
}

function presenceEngine(isHost: boolean, online: boolean): SyncEngine {
  const hostId = isHost ? USER_ID : OTHER_MEMBER_ID;
  const base = syncEngineDouble();
  return syncEngineDouble({
    db: { ...base.db, query: async () => [] },
    mutationFeedback: () => answeredEmpty(),
    unheardRefusals: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online,
      }),
      subscribe: () => () => undefined,
    },
    watch: watchRows((query: Sql<unknown>) => {
      if (/\bFROM\s+spaces\b/.test(query.sql)) {
        return {
          rows: () => [
            {
              id: SPACE_ID,
              title: 'Hosted Space',
              host_id: hostId,
              host_account_id: hostId,
              host_member_id: hostId,
              created_at: '2026-12-08T00:00:00.000Z',
              ended_at: null,
              stopped_at: null,
              deleted_at: null,
              visibility: 'private',
              is_open: 1,
              is_member: 1,
            },
          ],
          hydrated: () => true,
          subscribe: () => () => undefined,
        };
      }
      return {
        rows: () => [],
        hydrated: () => true,
        subscribe: () => () => undefined,
      };
    }),
  });
}

function spaceRouter() {
  const history = memoryHistory();
  history.set({ value: `/space/${SPACE_ID}` });
  return createRouter({
    routes: [
      {
        path: '/space/:id',
        component: () => (
          <NavigationSession history="memory">
            <ActiveSpaceBody
              spaceId={SPACE_ID}
              live
              onRequestStop={() => undefined}
              onRequestLeave={() => undefined}
              onPressHome={() => undefined}
            />
          </NavigationSession>
        ),
      },
    ],
    history: {
      get: history.get,
      set: history.set,
      init: history.listen,
      utils: { go: history.go },
    },
  });
}

function UnsyncedSpaceProviders(props: {
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly storage: SecureStorageStore;
  readonly engine: SyncEngine;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <TaskContext scope="content" viewport={{ width: 1200, height: 800 }}>
      <ClockProvider clock={props.time.clock} timers={props.time.timers}>
        <IdProvider createId={() => 'client-id-1'} random={() => 0.5}>
          <LoggerProvider
            value={createLogger({ name: 'test', now: props.time.clock.now })}
          >
            <KvProvider value={new KvImplInMemory()}>
              <AppLifecycleProvider value={ALWAYS_ON_LIFECYCLE}>
                <SecureStorageStoreProvider value={props.storage}>
                  <ConfigServiceProvider
                    value={{ getApiUrl: () => 'https://api.example' }}
                  >
                    <HttpClientProvider value={stubHttp}>
                      <AuthClientProvider port={stubAuthPort()}>
                        <SyncEngineProvider value={props.engine}>
                          <MutationClientContext value={stubMutationClient}>
                            <RoomTransportFactoryProvider
                              createTransport={stubTransport}
                            >
                              <AppGamesProvider
                                registry={{ games: [], clients: [] }}
                              >
                                <SpacesNavProvider>
                                  <ModerationProvider
                                    rules={shippedModerationRules()}
                                  >
                                    <SpaceManagementProvider spaceId={SPACE_ID}>
                                      <SpaceOpenRoomsStoreProvider>
                                        {props.children}
                                      </SpaceOpenRoomsStoreProvider>
                                    </SpaceManagementProvider>
                                  </ModerationProvider>
                                </SpacesNavProvider>
                              </AppGamesProvider>
                            </RoomTransportFactoryProvider>
                          </MutationClientContext>
                        </SyncEngineProvider>
                      </AuthClientProvider>
                    </HttpClientProvider>
                  </ConfigServiceProvider>
                </SecureStorageStoreProvider>
              </AppLifecycleProvider>
            </KvProvider>
          </LoggerProvider>
        </IdProvider>
      </ClockProvider>
    </TaskContext>
  );
}

const TAB = 'tab';

const always = <T,>(value: T) =>
  readable(
    () => value,
    () => () => {}
  );

function ledFromTab() {
  return {
    ...SpaceDeviceControlAttr.initialized([USER_ID]),
    ...SpaceDeviceControlAttr.controls({
      [USER_ID]: { clientId: TAB, token: 'first' },
    }),
  };
}

async function mountUnsyncedSpace(
  isHost: boolean,
  offline?: { readonly pick: string; readonly clientId: Accessor<string> }
) {
  const time = createHarnessClock();
  const storage = await hydratedStorage(offline?.pick ?? null);
  const room = await openSpaceRoom(
    SPACE_ID,
    offline && { state: always(ledFromTab()) }
  );
  const engine = presenceEngine(isHost, offline === undefined);
  const Router = spaceRouter();

  function MountRoom(): JSX.Element {
    const setEntry = useSpaceOpenRoomsRegistry();
    createEffect(
      () => offline?.clientId() ?? TAB,
      (clientId) => {
        setEntry(SPACE_ID, {
          admitted: true,
          room,
          clientId,
          isCurrent: () => true,
        });
      }
    );
    return null;
  }

  const view = renderWithI18n(() => (
    <UnsyncedSpaceProviders time={time} storage={storage} engine={engine}>
      <MountRoom />
      <SpaceRoomProvider spaceId={SPACE_ID}>
        <Router />
      </SpaceRoomProvider>
    </UnsyncedSpaceProviders>
  ));

  return { time, view, room, storage };
}

test('a host with a locally hydrated room enters their space after HOST_SYNC_GRACE_MS', async () => {
  const { time, view, room } = await mountUnsyncedSpace(true);
  try {
    await waitFor(() =>
      expect(view.queryByTestId(Handles.spaceLoading)).not.toBeNull()
    );
    time.clock.advance(HOST_SYNC_GRACE_MS - 1_000);
    flush();
    expect(view.queryByTestId(Handles.spaceLoading)).not.toBeNull();

    time.clock.advance(1_000);
    flush();
    await waitFor(() =>
      expect(view.queryByTestId(Handles.spaceLoading)).toBeNull()
    );
  } finally {
    view.unmount();
    room.close();
  }
});

test('a guest keeps waiting on space-loading after HOST_SYNC_GRACE_MS when unsynced', async () => {
  const { time, view, room } = await mountUnsyncedSpace(false);
  try {
    await waitFor(() =>
      expect(view.queryByTestId(Handles.spaceLoading)).not.toBeNull()
    );
    time.clock.advance(HOST_SYNC_GRACE_MS);
    flush();
    expect(view.queryByTestId(Handles.spaceLoading)).not.toBeNull();
  } finally {
    view.unmount();
    room.close();
  }
});

// regression: saved-pick-forgotten-while-opening
test('a game picked on this device is still there once the space has opened', async () => {
  const [clientId, setClientId] = createSignal(`away:${TAB}`);
  const { view, room, storage } = await mountUnsyncedSpace(true, {
    pick: 'demo',
    clientId,
  });
  try {
    await waitFor(() =>
      expect(view.queryByTestId(Handles.spaceLoading)).toBeNull()
    );
    flush();
    setClientId(TAB);
    flush();
    expect(storage.getValue(PICK_KEY)).toBe('demo');
  } finally {
    view.unmount();
    room.close();
  }
});
