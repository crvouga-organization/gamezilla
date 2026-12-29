import { afterEach, expect, test } from 'bun:test';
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
import { RoomClientsProvider } from '@platform/room-client/room-clients-context';
import type { ClientTransport } from '@platform/room-shared/transport';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
  type SyncStatusListener,
} from '@platform/sync-engine-snapshots-client/sync-status';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { DeferredGamesProvider } from '@product/spaces-client/deferred-games-provider';
import {
  EnsureGamesLoadedContext,
  useEnsureGamesLoaded,
} from '@product/spaces-client/game-registry-source';
import {
  AppGamesProvider,
  createDeferredGameRegistry,
  type DeferredGameRegistry,
  type GameRegistry,
  type GameRegistrySource,
} from '@product/spaces-client/games-provider';
import { RoomTransportFactoryProvider } from '@product/spaces-client/room-transport-factory';
import { SpaceOpenRoomsProvider } from '@product/spaces-client/space-open-rooms-context';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomEntry,
  useSpaceOpenRooms,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import {
  SPACE_REACH_RECHECK_MS,
  SPACE_REACH_WAIT_MS,
  useSpaceReach,
} from '@product/spaces-client/space-reachability';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import type { GameDefinition } from '@product/spaces-shared/game';
import { ROOM_ENDED } from '@product/spaces-shared/space-room-topic';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, flush } from 'solid-js';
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

const REACHABLE_STATUS: SyncEngineStatus = {
  ...INITIAL_SYNC_STATUS,
  hasEverSynced: true,
  online: true,
};

function makeSpaceEngine(options: {
  readonly hostMemberId: string;
  readonly joinPending: boolean;
  readonly status?: SyncEngine['status'];
  readonly refreshQueries?: SyncEngine['refreshQueries'];
}): SyncEngine {
  const base = syncEngineDouble();
  return syncEngineDouble({
    ...(options.refreshQueries === undefined
      ? {}
      : { refreshQueries: options.refreshQueries }),
    db: { ...base.db, query: async () => [] },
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
            is_open: 1,
            is_member: 1,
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
    status: options.status ?? {
      getSnapshot: () => REACHABLE_STATUS,
      subscribe: () => () => undefined,
    },
  });
}

function makeStubHttp(
  admissionStatus: () => number,
  refusal = 'not in the space'
): HttpClient {
  return {
    fetch: async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/room/ticket')) {
        return Response.json({ roomTicket: 'ticket-1' }, { status: 200 });
      }
      const status = admissionStatus();
      if (status === 403) {
        return Response.json({ error: refusal }, { status: 403 });
      }
      return new Response(null, { status });
    },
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
          value={createLogger({ name: 'test', now: props.time.clock.now })}
        >
          <KvProvider value={new KvImplInMemory()}>
            <AppLifecycleProvider value={ALWAYS_ON_LIFECYCLE}>
              <SecureStorageStoreProvider value={localStorageStore()}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'https://api.example' }}
                >
                  <HttpClientProvider value={props.http}>
                    <AuthClientProvider port={stubAuthPort()}>
                      <SyncEngineProvider value={props.engine}>
                        <RoomTransportFactoryProvider
                          createTransport={stubTransport}
                        >
                          {props.deferred === undefined ? (
                            <AppGamesProvider registry={props.registry}>
                              {props.children}
                            </AppGamesProvider>
                          ) : (
                            <DeferredGamesProvider registry={props.deferred}>
                              {props.children}
                            </DeferredGamesProvider>
                          )}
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

async function renderReach(options: {
  readonly http: HttpClient;
  readonly engine?: Partial<Parameters<typeof makeSpaceEngine>[0]>;
}) {
  const time = createHarnessClock();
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
      engine={makeSpaceEngine({
        hostMemberId: USER_ID,
        joinPending: false,
        ...options.engine,
      })}
      http={options.http}
      registry={{ games: [], clients: [] }}
    >
      <SpaceOpenRoomsStoreProvider>
        <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
          <ReachHarness />
        </RoomClientsProvider>
      </SpaceOpenRoomsStoreProvider>
    </TestShell>
  ));

  return {
    time,
    refusal: () => reachRef.current?.refusal(),
    tryAgain: () => reachRef.current?.tryAgain(),
    reconnectCalls: () => reconnectCalls,
    [Symbol.dispose]: () => {
      view.unmount();
      room.close();
    },
  };
}

test('useSpaceReach nudges room reconnect on admitted 204 while unsynced and on tryAgain', async () => {
  let status = 204;
  using reach = await renderReach({ http: makeStubHttp(() => status) });

  reach.time.clock.advance(SPACE_REACH_WAIT_MS);
  await waitFor(() => expect(reach.reconnectCalls()).toBe(1));
  expect(reach.refusal()).toBeNull();

  status = 403;
  reach.time.clock.advance(SPACE_REACH_RECHECK_MS);
  await waitFor(() =>
    expect(reach.refusal()).toEqual({
      reason: 'not in the space',
      ended: false,
      asks: 2,
      waitedMs: SPACE_REACH_WAIT_MS + SPACE_REACH_RECHECK_MS,
    })
  );

  reach.tryAgain();
  flush();
  expect(reach.reconnectCalls()).toBe(2);
  expect(reach.refusal()).toBeNull();
});

test('a room that ended is told as ended, and this device fetches the news it missed', async () => {
  let refreshes = 0;
  using reach = await renderReach({
    http: makeStubHttp(() => 403, ROOM_ENDED),
    engine: {
      refreshQueries: async () => {
        refreshes += 1;
      },
    },
  });

  reach.time.clock.advance(SPACE_REACH_WAIT_MS);
  await waitFor(() => expect(reach.refusal()?.ended).toBe(true));
  expect(refreshes).toBe(1);
});

// regression: space-reach-wait-starts-over
test('news about syncing does not start the wait for the space over again', async () => {
  let questions = 0;
  const listeners = new Set<SyncStatusListener>();
  let status = REACHABLE_STATUS;
  using reach = await renderReach({
    http: makeStubHttp(() => {
      questions += 1;
      return 403;
    }),
    engine: {
      status: {
        getSnapshot: () => status,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    },
  });

  const stepMs = SPACE_REACH_WAIT_MS / 4;
  for (const step of [1, 2, 3]) {
    reach.time.clock.advance(stepMs);
    status = { ...status, lastSyncedAtMs: step * stepMs };
    for (const listener of listeners) listener(status);
    flush();
  }
  expect(questions).toBe(0);
  reach.time.clock.advance(stepMs);
  await waitFor(() => expect(reach.refusal()?.asks).toBe(1));
  expect(questions).toBe(1);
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
