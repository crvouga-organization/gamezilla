import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  AppLifecycleProvider,
  type AppLifecycleProviderProps,
} from '@platform/device-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createLogger } from '@platform/logger-shared/logger';
import type { ClientTransport } from '@platform/room-shared/transport';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  AppGamesProvider,
  createDeferredGameRegistry,
  type GameRegistry,
  type GameRegistrySource,
} from '@product/spaces-client/games-provider';
import { RoomTransportFactoryProvider } from '@product/spaces-client/room-transport-factory';
import { SpaceOpenRoomsProvider } from '@product/spaces-client/space-open-rooms-context';
import { useSpaceOpenRooms } from '@product/spaces-client/space-open-rooms-store';
import type { GameDefinition } from '@product/spaces-shared/game';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { type ComponentProps, createEffect, Errored } from 'solid-js';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';

afterEach(cleanup);

const SPACE_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';

const stubGame: GameDefinition = {
  id: 'stub-game',
  commandRouters: [],
  eventRouters: [],
  recoverEffects: () => [],
};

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

function stubAuthPort(): ComponentProps<typeof AuthClientProvider>['port'] {
  const noop = () => Promise.resolve();
  return {
    provider: 'test',
    session: {
      getSnapshot: () => ({ isHydrated: true, session: null, error: null }),
      subscribe: () => () => undefined,
      refresh: noop,
    },
    signIn: noop,
    requestEmailLink: noop,
    signInWithEmailLink: noop,
    signOut: noop,
    signOutEverywhere: noop,
    listIdentities: () => Promise.resolve([]),
    prepareLink: noop,
    linkProvider: noop,
    unlinkProvider: () => Promise.resolve([]),
    createSeparateAccount: noop,
    getFreshToken: () => Promise.resolve(null),
  };
}

const HOST_ID = '44444444-4444-4444-8444-444444444444';

/** A guest whose own rows say whether they are in the space right now. */
function guestRows() {
  const listeners = new Set<() => void>();
  let isJoined = false;
  const spaces = [
    {
      id: SPACE_ID,
      title: 'Open space',
      host_id: HOST_ID,
      host_member_id: HOST_ID,
      host_account_id: HOST_ID,
      stopped_at: null,
      ended_at: null,
      deleted_at: null,
      visibility: 'public',
    },
  ];
  const mine = [{ space_id: SPACE_ID, device_id: DEVICE_ID }];
  const rowsFor = (query: Sql<unknown>) => {
    if (query.sql.includes('is_member') && !query.sql.includes('WHERE false'))
      return spaces.map((space) => ({
        ...space,
        is_open: isJoined ? 1 : 0,
        is_member: isJoined ? 1 : 0,
      }));
    if (query.sql.includes('WHERE false')) return [];
    if (query.sql.includes('FROM spaces_open_sessions'))
      return isJoined ? mine : [];
    return /\bFROM\s+spaces\b/.test(query.sql) ? spaces : [];
  };
  return {
    set: (joined: boolean) => {
      isJoined = joined;
      for (const heard of [...listeners]) heard();
    },
    engine: syncEngineDouble({
      watch: watchRows((query: Sql<unknown>) => {
        let shown = rowsFor(query);
        return {
          rows: () => {
            const next = rowsFor(query);
            if (JSON.stringify(next) !== JSON.stringify(shown)) shown = next;
            return shown;
          },
          hydrated: () => true,
          subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        };
      }),
      mutationFeedback: () => answeredEmpty(),
      subscribeQuery: settledQuerySubscription,
      status: {
        getSnapshot: () => ({
          ...INITIAL_SYNC_STATUS,
          hasEverSynced: true,
          online: true,
        }),
        subscribe: () => () => undefined,
      },
    }),
  };
}

function hostedStorageStore(): SecureStorageStore {
  return new SecureStorageStore({
    getItem: (key) => {
      if (key === LAST_LOCAL_ACCOUNT_ID_KEY) return Promise.resolve(USER_ID);
      if (key === DEVICE_ID_KEY) return Promise.resolve(DEVICE_ID);
      return Promise.resolve(null);
    },
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
}

function Providers(props: {
  readonly engine: SyncEngine;
  readonly createId: () => string;
  readonly onTransport: (clientId: string) => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const time = createHarnessClock();
  const store = hostedStorageStore();

  return (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={props.createId} random={() => 0.5}>
        <LoggerProvider
          value={createLogger({ name: 'test', now: time.clock.now })}
        >
          <KvProvider value={new KvImplInMemory()}>
            <AppLifecycleProvider value={ALWAYS_ON_LIFECYCLE}>
              <SecureStorageStoreProvider value={store}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'https://api.example' }}
                >
                  <AuthClientProvider port={stubAuthPort()}>
                    <SyncEngineProvider value={props.engine}>
                      <RoomTransportFactoryProvider
                        createTransport={(args) => {
                          props.onTransport(args.clientId);
                          return stubTransport();
                        }}
                      >
                        <AppGamesProvider registry={{ games: [], clients: [] }}>
                          {props.children}
                        </AppGamesProvider>
                      </RoomTransportFactoryProvider>
                    </SyncEngineProvider>
                  </AuthClientProvider>
                </ConfigServiceProvider>
              </SecureStorageStoreProvider>
            </AppLifecycleProvider>
          </KvProvider>
        </LoggerProvider>
      </IdProvider>
    </ClockProvider>
  );
}


function openTab() {
  const rows = guestRows();
  const clientIds: string[] = [];
  let created = 0;
  let view: () => () => void = () => {
    throw new Error('the tab is not mounted');
  };
  function Tab(): JSX.Element {
    const rooms = useSpaceOpenRooms();
    view = () => rooms.view(SPACE_ID);
    return null;
  }
  const mounted = render(() => (
    <Providers
      engine={rows.engine}
      createId={() => `id-${String(++created)}`}
      onTransport={(clientId) => clientIds.push(clientId)}
    >
      <SpaceOpenRoomsProvider>
        <Tab />
      </SpaceOpenRoomsProvider>
    </Providers>
  ));
  const connects = async (change: () => void) => {
    const before = clientIds.length;
    change();
    await waitFor(() => expect(clientIds.length).toBeGreaterThan(before));
    return clientIds.at(-1);
  };
  return {
    show: () => view(),
    connects,
    join: () => rows.set(true),
    leave: () => rows.set(false),
    unmount: () => mounted.unmount(),
  };
}

// regression: rejoined-guest-told-another-device-controls
test('a tab that stays on a space keeps one device id while its person leaves and joins again', async () => {
  const tab = openTab();
  const preview = await tab.connects(() => tab.show());
  expect(preview).toBeString();
  for (const change of [tab.join, tab.leave, tab.join, tab.leave, tab.join])
    expect(await tab.connects(change)).toBe(preview);
  tab.unmount();
});

test('a space that was left and closed gets a new device id next time', async () => {
  const tab = openTab();
  let close = (): void => undefined;
  const first = await tab.connects(() => {
    close = tab.show();
  });
  expect(await tab.connects(tab.join)).toBe(first);
  expect(await tab.connects(tab.leave)).toBe(first);
  close();
  await Promise.resolve();
  const second = await tab.connects(() => {
    tab.show();
  });
  expect(second).toBeString();
  expect(second).not.toBe(first);
  tab.unmount();
});

test('closing the page of a space the person is still in keeps its device id', async () => {
  const tab = openTab();
  let close = (): void => undefined;
  const first = await tab.connects(() => {
    close = tab.show();
  });
  expect(await tab.connects(tab.join)).toBe(first);
  expect(await tab.connects(close)).toBe(`lobby:${String(first)}`);
  expect(await tab.connects(() => tab.show())).toBe(first);
  tab.unmount();
});
