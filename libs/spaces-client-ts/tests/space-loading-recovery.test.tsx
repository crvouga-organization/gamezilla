import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { DeferredGamesProvider } from '@libs/spaces-client-ts/deferred-games-provider';
import {
  EnsureGamesLoadedContext,
  useEnsureGamesLoaded,
} from '@libs/spaces-client-ts/game-registry-source';
import {
  AppGamesProvider,
  createDeferredGameRegistry,
  type DeferredGameRegistry,
  type GameRegistry,
  type GameRegistrySource,
} from '@libs/spaces-client-ts/games-provider';
import { RoomTransportFactoryProvider } from '@libs/spaces-client-ts/room-transport-factory';
import { SpaceOpenRoomsProvider } from '@libs/spaces-client-ts/space-open-rooms-context';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomEntry,
  useSpaceOpenRooms,
  useSpaceOpenRoomsRegistry,
} from '@libs/spaces-client-ts/space-open-rooms-store';
import {
  SPACE_REACH_RECHECK_MS,
  SPACE_REACH_WAIT_MS,
  useSpaceReach,
} from '@libs/spaces-client-ts/space-reachability';
import { SPACE_ROOM_NAME } from '@libs/spaces-client-ts/use-space-room-selector';
import type { GameDefinition } from '@libs/spaces-shared-ts/game';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  AppLifecycleProvider,
  type AppLifecycleProviderProps,
} from '@pkgs/device-client-ts/solid';
import { HttpClientProvider } from '@pkgs/http-client-client-ts/solid';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { RoomClientsProvider } from '@pkgs/room-root-client-ts/room-clients-context';
import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, flush, Show, untrack } from 'solid-js';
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

function localStorageStore(): SecureStorageStore {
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

const PENDING_JOIN_FEEDBACK = [
  {
    mutationId: 'm1',
    status: 'pending' as const,
    rejectionId: null,
    code: null,
    message: null,
  },
];

function makeSpaceEngine(options: {
  readonly hostMemberId: string;
  readonly joinPending: boolean;
}): SyncEngine {
  const base = syncEngineDouble();
  return syncEngineDouble({
    db: { ...base.db, query: () => Promise.resolve([]) },
    watch: watchRows((query: Sql<unknown>) => {
      let rows: readonly Record<string, unknown>[] = [];
      if (query.sql.includes('FROM spaces_open_sessions')) {
        rows = [{ space_id: SPACE_ID }];
      } else if (/\bFROM\s+spaces\b/.test(query.sql)) {
        rows = [
          {
            id: SPACE_ID,
            title: 'Hosted Space',
            host_id: USER_ID,
            created_at: '2026-12-08T00:00:00.000Z',
            ended_at: null,
            stopped_at: null,
            visibility: 'private',
            host_account_id: USER_ID,
            host_member_id: options.hostMemberId,
          },
        ];
      }
      return {
        rows: () => rows,
        hydrated: () => true,
        subscribe: () => () => undefined,
      };
    }),
    mutationFeedback: () =>
      options.joinPending
        ? {
            getSnapshot: () => PENDING_JOIN_FEEDBACK,
            getHydrated: () => true,
            subscribe: () => () => undefined,
          }
        : answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: true,
      }),
      subscribe: () => () => undefined,
    },
  });
}

function makeStubHttp(admissionStatus: () => number): HttpClient {
  return {
    fetch: (input) =>
      new Promise((resolve) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (url.includes('/api/room/ticket')) {
          resolve(Response.json({ roomTicket: 'ticket-1' }, { status: 200 }));
          return;
        }
        const status = admissionStatus();
        if (status === 403) {
          resolve(
            Response.json({ error: 'not in the space' }, { status: 403 })
          );
          return;
        }
        resolve(new Response(null, { status }));
      }),
  };
}

function TestShell(props: {
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly engine: SyncEngine;
  readonly http: HttpClient;
  readonly registry: GameRegistrySource;
  readonly deferred?: DeferredGameRegistry | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <ClockProvider clock={props.time.clock} timers={props.time.timers}>
      <IdProvider createId={() => 'client-id-1'} random={() => 0.5}>
        <LoggerProvider
          value={createLogger({
            name: 'test',
            now: untrack(() => props.time.clock.now),
          })}
        >
          <KvProvider value={new KvImplInMemory()}>
            <AppLifecycleProvider value={ALWAYS_ON_LIFECYCLE}>
              <SecureStorageStoreProvider value={localStorageStore()}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'https://api.example' }}
                >
                  <HttpClientProvider value={untrack(() => props.http)}>
                    <AuthClientProvider port={stubAuthPort()}>
                      <SyncEngineProvider value={untrack(() => props.engine)}>
                        <RoomTransportFactoryProvider
                          createTransport={stubTransport}
                        >
                          <Show
                            when={props.deferred}
                            fallback={
                              <AppGamesProvider registry={props.registry}>
                                {props.children}
                              </AppGamesProvider>
                            }
                          >
                            {(deferred) => (
                              <DeferredGamesProvider registry={deferred()}>
                                {props.children}
                              </DeferredGamesProvider>
                            )}
                          </Show>
                        </RoomTransportFactoryProvider>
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
  );
}

test('useSpaceReach nudges room reconnect on admitted 204 while unsynced and on tryAgain', async () => {
  const time = createHarnessClock();
  let status = 204;
  let reconnectCalls = 0;
  const room = await openSpaceRoom(SPACE_ID, {
    reconnect: () => {
      reconnectCalls += 1;
    },
  });
  const reachRef: { current: ReturnType<typeof useSpaceReach> | null } = {
    current: null,
  };

  function ReachHarness(): JSX.Element {
    const setEntry = useSpaceOpenRoomsRegistry();
    createEffect(
      () => true,
      () => {
        setEntry(SPACE_ID, {
          admitted: true,
          room,
          clientId: 'tab',
          isCurrent: () => true,
        });
      }
    );
    reachRef.current = useSpaceReach(() => SPACE_ID);
    return null;
  }

  const view = render(() => (
    <TestShell
      time={time}
      engine={makeSpaceEngine({ hostMemberId: USER_ID, joinPending: false })}
      http={makeStubHttp(() => status)}
      registry={{ games: [], clients: [] }}
    >
      <SpaceOpenRoomsStoreProvider>
        <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
          <ReachHarness />
        </RoomClientsProvider>
      </SpaceOpenRoomsStoreProvider>
    </TestShell>
  ));

  try {
    time.clock.advance(SPACE_REACH_WAIT_MS);
    await waitFor(() => expect(reconnectCalls).toBe(1));
    expect(reachRef.current?.unreachable()).toBe(false);

    status = 403;
    time.clock.advance(SPACE_REACH_RECHECK_MS);
    await waitFor(() => expect(reachRef.current?.unreachable()).toBe(true));

    reachRef.current?.tryAgain();
    flush();
    expect(reconnectCalls).toBe(2);
    expect(reachRef.current?.unreachable()).toBe(false);
  } finally {
    view.unmount();
    room.close();
  }
});

test('SpaceOpenRoomsProvider admits host matched by host_account_id even when joinSpace feedback is pending', async () => {
  const time = createHarnessClock();
  let admitted: boolean | null = null;

  function Probe(): JSX.Element {
    const entry = useSpaceOpenRoomEntry(() => SPACE_ID);
    createEffect(entry, (current) => {
      if (current !== null) admitted = current.admitted;
    });
    return null;
  }

  const view = render(() => (
    <TestShell
      time={time}
      engine={makeSpaceEngine({
        hostMemberId: OTHER_MEMBER_ID,
        joinPending: true,
      })}
      http={makeStubHttp(() => 204)}
      registry={{ games: [], clients: [] }}
    >
      <SpaceOpenRoomsProvider>
        <Probe />
      </SpaceOpenRoomsProvider>
    </TestShell>
  ));

  try {
    await waitFor(() => expect(admitted).toBe(true));
  } finally {
    view.unmount();
  }
});

test('DeferredGamesProvider retries loading after a transient failure and opens the space room', async () => {
  const time = createHarnessClock();
  let attempts = 0;
  const ensureRef: { current: (() => void) | null } = { current: null };
  let opened = false;

  const registry = createDeferredGameRegistry(() => {
    attempts += 1;
    if (attempts === 1) {
      return Promise.reject(new Error('transient chunk fetch failure'));
    }
    return Promise.resolve<GameRegistry>({ games: [stubGame], clients: [] });
  });

  function Probe(): JSX.Element {
    ensureRef.current = useEnsureGamesLoaded();
    const entry = useSpaceOpenRoomEntry(() => SPACE_ID);
    createEffect(entry, (current) => {
      if (current !== null) opened = true;
    });
    return null;
  }

  const view = render(() => (
    <TestShell
      time={time}
      engine={makeSpaceEngine({ hostMemberId: USER_ID, joinPending: false })}
      http={makeStubHttp(() => 204)}
      registry={{ games: [], clients: [] }}
      deferred={registry}
    >
      <SpaceOpenRoomsProvider>
        <Probe />
      </SpaceOpenRoomsProvider>
    </TestShell>
  ));

  try {
    await waitFor(() => expect(attempts).toBe(1));
    expect(opened).toBe(false);

    ensureRef.current?.();
    await waitFor(() => expect(attempts).toBe(2));
    await waitFor(() => expect(opened).toBe(true));
  } finally {
    view.unmount();
  }
});

test('viewing an already-open space retries deferred game loading after an earlier failure', async () => {
  const time = createHarnessClock();
  let attempts = 0;
  let opened = false;
  const openViewRef: { current: (() => () => void) | null } = { current: null };

  const registry = createDeferredGameRegistry(() => {
    attempts += 1;
    if (attempts === 1) {
      return Promise.reject(new Error('transient boot chunk failure'));
    }
    return Promise.resolve<GameRegistry>({ games: [stubGame], clients: [] });
  });

  function Probe(): JSX.Element {
    const rooms = useSpaceOpenRooms();
    openViewRef.current = () => rooms.view(SPACE_ID);
    const entry = useSpaceOpenRoomEntry(() => SPACE_ID);
    createEffect(entry, (current) => {
      if (current !== null) opened = true;
    });
    return null;
  }

  const view = render(() => (
    <TestShell
      time={time}
      engine={makeSpaceEngine({ hostMemberId: USER_ID, joinPending: false })}
      http={makeStubHttp(() => 204)}
      registry={{ games: [], clients: [] }}
      deferred={registry}
    >
      <SpaceOpenRoomsProvider>
        <Probe />
      </SpaceOpenRoomsProvider>
    </TestShell>
  ));

  let stopViewing: (() => void) | null = null;
  try {
    await waitFor(() => expect(attempts).toBe(1));
    expect(opened).toBe(false);

    stopViewing = openViewRef.current?.() ?? null;
    flush();
    await waitFor(() => expect(attempts).toBe(2));
    await waitFor(() => expect(opened).toBe(true));
  } finally {
    stopViewing?.();
    view.unmount();
  }
});

test('useSpaceReach retries loading the space module when no room entry exists yet', async () => {
  const time = createHarnessClock();
  let ensureCalls = 0;
  const reachRef: { current: ReturnType<typeof useSpaceReach> | null } = {
    current: null,
  };

  function ReachHarness(): JSX.Element {
    reachRef.current = useSpaceReach(() => SPACE_ID);
    return null;
  }

  const view = render(() => (
    <TestShell
      time={time}
      engine={makeSpaceEngine({ hostMemberId: USER_ID, joinPending: false })}
      http={makeStubHttp(() => 204)}
      registry={{ games: [], clients: [] }}
    >
      <EnsureGamesLoadedContext
        value={() => {
          ensureCalls += 1;
        }}
      >
        <SpaceOpenRoomsStoreProvider>
          <RoomClientsProvider rooms={null}>
            <ReachHarness />
          </RoomClientsProvider>
        </SpaceOpenRoomsStoreProvider>
      </EnsureGamesLoadedContext>
    </TestShell>
  ));

  try {
    time.clock.advance(SPACE_REACH_WAIT_MS);
    await waitFor(() => expect(ensureCalls).toBe(1));

    reachRef.current?.tryAgain();
    flush();
    expect(ensureCalls).toBe(2);
  } finally {
    view.unmount();
  }
});
