import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createAlwaysAvailableOrigin } from '@platform/http-client-shared/origin-availability';
import { OriginAvailabilityProvider } from '@platform/http-context-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createLogger } from '@platform/logger-shared/logger';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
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
import { GamesMainMenu } from '@product/spaces-client/games-main-menu';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';
import { SpaceHomeScreenView } from '@product/spaces-client/space-home-screen-view';
import { SpaceModesProvider } from '@product/spaces-client/space-modes-context';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import {
  type SpaceScreenChromeValue,
  SpaceScreenChromeValueProvider,
} from '@product/spaces-client/space-screen-chrome';
import { SpaceScreenFrame } from '@product/spaces-client/space-screen-frame';
import { SpaceSessionUiProvider } from '@product/spaces-client/space-session-ui-context';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import { LAUNCHER_MODES } from '@product/spaces-client/spaces-story.example';
import type { StoredBrowse } from '@product/spaces-client/use-offline-game-browse';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import {
  GAME_HOME_SCREEN,
  GamesRoomAttr,
  type SelectedGameId,
  SelectGame,
  ShowGameScreen,
} from '@product/spaces-shared/games';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, flush } from 'solid-js';
import { openSpaceRoom, watchTestRoom } from './open-space-room';
import { SAMPLE_GAMES, SAMPLE_MODES } from './space-home-games';
import { stubAuthPort } from './stub-auth-port';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const SPACE_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const noop = (): void => undefined;

type Viewpoint = 'host' | 'guest';

function chrome(role: Viewpoint): SpaceScreenChromeValue {
  return {
    spaceId: SPACE_ID,
    spaceName: 'Friday game night',
    title: 'Friday game night',
    runsRoom: role === 'host',
    hostName: 'avery',
    people: [
      { id: USER_ID, kind: 'person', name: 'avery', host: true, you: true },
    ],
    hostOffline: false,
    status: 'ready',
    onBack: noop,
    backLabel: undefined,
    backTarget: 'Spaces',
    onMembers: noop,
    onSettings: role === 'host' ? noop : undefined,
    onMinimize: noop,
    onLeave: noop,
    onStop: role === 'host' ? noop : undefined,
    onPersonAction: noop,
    personCapabilities: [],
    testIds: {
      back: Handles.spaceBackToSpaces,
      title: Handles.spaceTitle,
      people: Handles.spaceMembersButton,
      settings: Handles.spaceSettings,
      minimize: Handles.spaceClose,
      leave: Handles.spaceLeave,
      stop: Handles.spaceStop,
    },
  };
}

async function openHostSpaceRoom(options: { readonly synced?: boolean } = {}) {
  let synced = options.synced ?? true;
  const base = await openSpaceRoom(SPACE_ID);
  const baseSnapshot = base.state.read;
  const baseDispatch = base.command.bind(base);
  let selected: SelectedGameId = null;
  let shownScreen = GAME_HOME_SCREEN;
  let controller = 'this-device';
  const { notify, watch } = watchTestRoom(base);
  return Object.assign(base, {
    transfer: (clientId: string) => {
      controller = clientId;
      notify();
    },
    sync: () => {
      synced = true;
      notify();
    },
    state: readable(
      () => ({
        ...baseSnapshot(),
        ...SpaceDeviceControlAttr.controls({
          [USER_ID]: { clientId: controller, token: 'control' },
        }),
        ...GamesRoomAttr.selected(selected),
        ...GamesRoomAttr.screen(shownScreen),
      }),
      watch
    ),
    status: readable(
      () => ({ ...OFFLINE_STATUS, isSynced: synced, isConnected: synced }),
      watch
    ),
    command: (payload: Parameters<typeof base.command>[0]) => {
      if (SelectGame.is(payload)) {
        const prev = selected;
        selected = payload.payload.game;
        if (payload.payload.screen !== undefined)
          shownScreen = payload.payload.screen;
        else if (prev !== null && prev !== selected)
          shownScreen = GAME_HOME_SCREEN;
        notify();
        return;
      }
      if (ShowGameScreen.is(payload)) {
        shownScreen = payload.payload.screen;
        notify();
        return;
      }
      baseDispatch(payload);
    },
  });
}

function createBrowse(): StoredBrowse {
  const [local, setLocal] = createSignal<ReturnType<StoredBrowse['local']>>({
    kind: 'room',
  });
  return {
    local,
    ready: () => true,
    choose: (next) => setLocal(next),
  };
}

function HeldRoom(props: {
  readonly room: Awaited<ReturnType<typeof openHostSpaceRoom>>;
}): JSX.Element {
  const setEntry = useSpaceOpenRoomsRegistry();
  createEffect(
    () => props.room,
    (room) => {
      setEntry(SPACE_ID, {
        room,
        admitted: true,
        clientId: 'this-device',
        isCurrent: () => true,
      });
      return () => setEntry(SPACE_ID, null);
    }
  );
  return null;
}

function createSpaceRouter(browse: StoredBrowse) {
  const history = memoryHistory();
  history.set({ value: `/space/${SPACE_ID}` });
  return createRouter({
    routes: [
      {
        path: '/space/:id',
        component: () => <GamesMainMenu browse={browse} />,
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

function createHostEngine(onWatch?: (sql: string) => void): SyncEngine {
  return syncEngineDouble({
    watch: watchRows((query) => {
      onWatch?.(query.sql);
      const rows = /\bFROM\s+spaces\b/.test(query.sql)
        ? [
            {
              id: SPACE_ID,
              title: 'Friday game night',
              host_id: USER_ID,
              host_account_id: USER_ID,
              host_member_id: USER_ID,
              ended_at: null,
              deleted_at: null,
              is_open: 1,
              is_member: 1,
            },
          ]
        : [];
      return {
        rows: () => rows,
        hydrated: () => true,
        subscribe: () => () => undefined,
      };
    }),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
      subscribe: () => () => undefined,
    },
  });
}

function SpaceRouteShell(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <NavigationSession history="memory">
      <SpacesNavProvider>
        <GamesRegistryProvider value={SAMPLE_GAMES}>
          <SpaceModesProvider value={SAMPLE_MODES}>
            <SpaceSessionUiProvider
              value={{
                spaceId: SPACE_ID,
                onRequestStop: noop,
                onRequestLeave: noop,
                onPressHome: noop,
              }}
            >
              <SpaceScreenChromeValueProvider value={chrome('host')}>
                <SpaceScreenFrame>{props.children}</SpaceScreenFrame>
              </SpaceScreenChromeValueProvider>
            </SpaceSessionUiProvider>
          </SpaceModesProvider>
        </GamesRegistryProvider>
      </SpacesNavProvider>
    </NavigationSession>
  );
}

function SpaceActionsTestTree(props: {
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly kv: KvImplInMemory;
  readonly store: SecureStorageStore;
  readonly engine: SyncEngine;
  readonly room: Awaited<ReturnType<typeof openHostSpaceRoom>>;
  readonly Router: ReturnType<typeof createRouter>;
}): JSX.Element {
  return (
    <ClockProvider clock={props.time.clock} timers={props.time.timers}>
      <TaskContext viewport={{ width: 1280, height: 800 }}>
        <IdProvider createId={() => USER_ID} random={() => 0.5}>
          <LoggerProvider
            value={createLogger({ name: 'test', now: props.time.clock.now })}
          >
            <KvProvider value={props.kv}>
              <ConfigServiceProvider
                value={{ getApiUrl: () => 'https://api.example' }}
              >
                <SecureStorageStoreProvider value={props.store}>
                  <AuthClientProvider port={stubAuthPort()}>
                    <OriginAvailabilityProvider
                      value={createAlwaysAvailableOrigin()}
                    >
                      <SyncEngineProvider value={props.engine}>
                        <SpaceOpenRoomsStoreProvider>
                          <HeldRoom room={props.room} />
                          <SpaceRoomProvider spaceId={SPACE_ID}>
                            <props.Router>
                              {(route) => (
                                <SpaceRouteShell>
                                  {route.children}
                                </SpaceRouteShell>
                              )}
                            </props.Router>
                          </SpaceRoomProvider>
                        </SpaceOpenRoomsStoreProvider>
                      </SyncEngineProvider>
                    </OriginAvailabilityProvider>
                  </AuthClientProvider>
                </SecureStorageStoreProvider>
              </ConfigServiceProvider>
            </KvProvider>
          </LoggerProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  );
}

async function mountMenu(args: {
  readonly kv: KvImplInMemory;
  readonly synced?: boolean;
  readonly onWatch?: (sql: string) => void;
}) {
  const time = createHarnessClock();
  const room = await openHostSpaceRoom(
    args.synced === undefined ? {} : { synced: args.synced }
  );
  const engine = createHostEngine(args.onWatch);
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(USER_ID),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const browse = createBrowse();
  const choose = mock(browse.choose);
  const Router = createSpaceRouter({ ...browse, choose });

  const mounted = renderWithI18n(() => (
    <SpaceActionsTestTree
      time={time}
      kv={args.kv}
      store={store}
      engine={engine}
      room={room}
      Router={Router}
    />
  ));

  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();
  await waitFor(() =>
    expect(
      screen
        .getByTestId(Handles.spaceMode('vs-bot'))
        .getAttribute('aria-disabled')
    ).not.toBe('true')
  );

  return { ...mounted, room, choose };
}

test('the mode launcher shares one policy observation across role checks', async () => {
  const policy = mock();
  await mountMenu({
    kv: new KvImplInMemory(),
    onWatch: (sql) => {
      if (/FROM\s+client_config\b/.test(sql)) policy();
    },
  });
  expect(policy).toHaveBeenCalledTimes(1);
});

test('space home launches a mode directly and lets the host switch games inside it', async () => {
  const kv = new KvImplInMemory();
  const { room } = await mountMenu({ kv });

  expect(screen.getByTestId(Handles.spaceModes)).toBeTruthy();
  expect(screen.queryByTestId(Handles.gameMenu('example-board'))).toBeNull();

  fireEvent.click(screen.getByTestId(Handles.spaceMode('vs-bot')));

  await waitFor(() => {
    expect(GamesRoomAttr.selected.from(room.state.read())).toBe(
      'example-board'
    );
    expect(GamesRoomAttr.screen.from(room.state.read())).toBe('vs-bot');
  });

  const select = await screen.findByTestId(Handles.spaceGameSelect);
  expect(select.getAttribute('data-target')).toBe('example-board');
  fireEvent.click(select);
  fireEvent.click(
    await screen.findByTestId(Handles.spaceGameOption('example-race'))
  );

  await waitFor(() => {
    expect(GamesRoomAttr.selected.from(room.state.read())).toBe('example-race');
    expect(GamesRoomAttr.screen.from(room.state.read())).toBe('vs-bot');
  });
});

test('a mode remembers its most recently chosen game across a remount', async () => {
  const kv = new KvImplInMemory();
  const first = await mountMenu({ kv });

  fireEvent.click(screen.getByTestId(Handles.spaceMode('vs-bot')));
  await screen.findByTestId('opened-example-board-vs-bot');
  fireEvent.click(screen.getByTestId(Handles.spaceGameSelect));
  fireEvent.click(
    await screen.findByTestId(Handles.spaceGameOption('example-race'))
  );
  await screen.findByTestId('opened-example-race-vs-bot');
  fireEvent.click(screen.getByTestId('dummy-back-to-games'));
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spaceModes)).toBeTruthy()
  );

  first.unmount();

  const second = await mountMenu({ kv });
  fireEvent.click(screen.getByTestId(Handles.spaceMode('vs-bot')));
  await waitFor(() => {
    expect(GamesRoomAttr.selected.from(second.room.state.read())).toBe(
      'example-race'
    );
    expect(GamesRoomAttr.screen.from(second.room.state.read())).toBe('vs-bot');
  });
});

// regression: host-game-tap-before-room-syncs
test('a mode tapped before the room syncs opens at once and reaches the room once it syncs', async () => {
  const { room } = await mountMenu({ kv: new KvImplInMemory(), synced: false });

  fireEvent.click(screen.getByTestId(Handles.spaceMode('puzzle-library')));
  await waitFor(() => {
    expect(
      screen.getByTestId('opened-example-puzzle-puzzle-library')
    ).toBeTruthy();
  });
  expect(GamesRoomAttr.selected.from(room.state.read())).toBeNull();

  room.sync();
  await waitFor(() => {
    expect(GamesRoomAttr.selected.from(room.state.read())).toBe(
      'example-puzzle'
    );
    expect(GamesRoomAttr.screen.from(room.state.read())).toBe('puzzle-library');
  });
});

test('the host launcher follows control between devices without a reload', async () => {
  const { room } = await mountMenu({ kv: new KvImplInMemory() });
  const tile = screen.getByTestId(Handles.spaceMode('vs-bot'));
  expect(tile.getAttribute('aria-disabled')).toBeNull();
  room.transfer('another-device');
  flush();
  expect(tile.getAttribute('aria-disabled')).toBe('true');
  room.transfer('this-device');
  flush();
  expect(tile.getAttribute('aria-disabled')).toBeNull();
});

test('a guest sees read-only modes without a game picker', () => {
  const time = createHarnessClock();
  const onSelectMode = mock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 1280, height: 800 }}>
        <SpaceScreenChromeValueProvider value={chrome('guest')}>
          <SpaceScreenFrame>
            <SpaceHomeScreenView
              modes={LAUNCHER_MODES}
              can={{
                chooseGame: false,
                setUpGame: false,
                managePeople: false,
              }}
              onSelectMode={onSelectMode}
            />
          </SpaceScreenFrame>
        </SpaceScreenChromeValueProvider>
      </TaskContext>
    </ClockProvider>
  ));

  const tile = screen.getByTestId(Handles.spaceMode('vs-bot'));
  expect(tile.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(tile);
  expect(onSelectMode).not.toHaveBeenCalled();
});

test('opening and closing an already synced mode skips offline storage writes', async () => {
  const { choose } = await mountMenu({ kv: new KvImplInMemory() });
  fireEvent.click(screen.getByTestId(Handles.spaceMode('puzzle-library')));
  fireEvent.click(await screen.findByTestId('dummy-back-to-games'));
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spaceModes)).toBeTruthy()
  );
  expect(choose).not.toHaveBeenCalled();
});

test('automatic restoration cannot switch a host to another game but explicit return can', async () => {
  const { room } = await mountMenu({ kv: new KvImplInMemory() });
  fireEvent.click(screen.getByTestId(Handles.spaceMode('vs-bot')));
  fireEvent.click(await screen.findByTestId('dummy-restore-race'));
  flush();
  expect(GamesRoomAttr.selected.from(room.state.read())).toBe('example-board');
  expect(GamesRoomAttr.screen.from(room.state.read())).toBe('vs-bot');
  fireEvent.click(screen.getByTestId('dummy-open-race'));
  flush();
  expect(GamesRoomAttr.selected.from(room.state.read())).toBe('example-race');
  expect(GamesRoomAttr.screen.from(room.state.read())).toBe('matchmaking');
});

test('an automatic restore opens the selected game once and leaves later screen changes intact', async () => {
  const { room } = await mountMenu({ kv: new KvImplInMemory() });
  fireEvent.click(screen.getByTestId(Handles.spaceMode('vs-bot')));
  const restore = await screen.findByTestId('dummy-restore-board');
  const warn = spyOn(console, 'warn');
  const error = spyOn(console, 'error');
  try {
    fireEvent.click(restore);
    flush();
    expect(GamesRoomAttr.screen.from(room.state.read())).toBe('matchmaking');
    fireEvent.click(screen.getByTestId('dummy-open-puzzles'));
    flush();
    expect(GamesRoomAttr.screen.from(room.state.read())).toBe('puzzle-library');
    const logs = [...warn.mock.calls, ...error.mock.calls].flat().map(String);
    expect(
      logs.filter((line) => line.includes('STRICT_READ_UNTRACKED'))
    ).toEqual([]);
  } finally {
    warn.mockRestore();
    error.mockRestore();
  }
});
