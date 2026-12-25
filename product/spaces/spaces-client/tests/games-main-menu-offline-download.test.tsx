import { afterEach, expect, test } from 'bun:test';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type {
  OriginAvailability,
  OriginAvailabilityPhase,
} from '@platform/http-client-shared/origin-availability';
import { OriginAvailabilityProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createLogger } from '@platform/logger-shared/logger';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  NavigationSession,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import { GameSetupMode } from '@product/spaces-client/game-setup-mode';
import { GamesMainMenu } from '@product/spaces-client/games-main-menu';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';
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
import type { StoredBrowse } from '@product/spaces-client/use-offline-game-browse';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import {
  GamesRoomAttr,
  type SelectedGameId,
  SelectGame,
} from '@product/spaces-shared/games';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Errored, flush } from 'solid-js';
import { openSpaceRoom, watchTestRoom } from './open-space-room';
import { createOriginDouble } from './origin-double';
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

function createBrowse(): {
  readonly browse: StoredBrowse;
  readonly current: () => ReturnType<StoredBrowse['local']>;
} {
  const [local, setLocal] = createSignal<ReturnType<StoredBrowse['local']>>({
    kind: 'room',
  });
  return {
    browse: {
      local,
      ready: () => true,
      choose: (choice) => setLocal(choice),
    },
    current: local,
  };
}

function chrome(): SpaceScreenChromeValue {
  return {
    spaceId: SPACE_ID,
    spaceName: 'crvouga’s space',
    title: 'crvouga’s space',
    runsRoom: true,
    hostName: 'crvouga',
    people: [
      { id: USER_ID, kind: 'person', name: 'crvouga', host: true, you: true },
    ],
    hostOffline: false,
    status: 'ready',
    onBack: noop,
    backLabel: undefined,
    onMembers: noop,
    onSettings: noop,
    onMinimize: noop,
    onLeave: noop,
    onStop: noop,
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

async function openHostSpaceRoom() {
  const base = await openSpaceRoom(SPACE_ID);
  const baseSnapshot = base.state.read;
  const baseDispatch = base.command.bind(base);
  let selected: SelectedGameId = null;
  let synced = true;
  const selections: SelectedGameId[] = [];
  const { notify, watch } = watchTestRoom(base);
  return Object.assign(base, {
    selections,
    setSynced: (next: boolean) => {
      synced = next;
      notify();
    },
    state: readable(
      () => ({
        ...baseSnapshot(),
        ...GamesRoomAttr.selected(selected),
      }),
      watch
    ),
    status: readable(
      () => ({ ...OFFLINE_STATUS, isSynced: synced, isConnected: synced }),
      watch
    ),
    command: (payload: Parameters<typeof base.command>[0]) => {
      if (SelectGame.is(payload)) {
        selected = payload.payload.game;
        selections.push(selected);
        notify();
        return;
      }
      baseDispatch(payload);
    },
  });
}

function createSpaceEngine(initialOnline: boolean) {
  let online = initialOnline;
  const listeners = new Set<Parameters<SyncEngine['status']['subscribe']>[0]>();
  const snapshot = () => ({ ...INITIAL_SYNC_STATUS, online });
  const engine = syncEngineDouble({
    watch: watchRows((query) => {
      const rows = /\bFROM\s+spaces\b/.test(query.sql)
        ? [
            {
              id: SPACE_ID,
              title: 'crvouga’s space',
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
      getSnapshot: snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  });
  return {
    engine,
    setOnline: (next: boolean) => {
      online = next;
      const current = snapshot();
      for (const listener of listeners) listener(current);
    },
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

function SpaceRouteProviders(props: {
  readonly games: readonly GameClientDefinition[];
  readonly outerErrors: unknown[];
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <NavigationSession history="memory">
      <SpacesNavProvider>
        <GamesRegistryProvider value={props.games}>
          <SpaceSessionUiProvider
            value={{
              spaceId: SPACE_ID,
              onRequestStop: noop,
              onRequestLeave: noop,
              onPressHome: noop,
            }}
          >
            <SpaceScreenChromeValueProvider value={chrome()}>
              <Errored
                fallback={(error) => {
                  const err = error();
                  props.outerErrors.push(err);
                  return (
                    <Observation testId="root-crash">
                      {err instanceof Error ? err.message : String(err)}
                    </Observation>
                  );
                }}
              >
                <SpaceScreenFrame>{props.children}</SpaceScreenFrame>
              </Errored>
            </SpaceScreenChromeValueProvider>
          </SpaceSessionUiProvider>
        </GamesRegistryProvider>
      </SpacesNavProvider>
    </NavigationSession>
  );
}

function SpaceTestTree(props: {
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly store: SecureStorageStore;
  readonly origin: OriginAvailability;
  readonly engine: SyncEngine;
  readonly room: Awaited<ReturnType<typeof openHostSpaceRoom>>;
  readonly games: readonly GameClientDefinition[];
  readonly outerErrors: unknown[];
  readonly Router: ReturnType<typeof createRouter>;
}): JSX.Element {
  return (
    <ClockProvider clock={props.time.clock} timers={props.time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <IdProvider createId={() => USER_ID} random={() => 0.5}>
          <LoggerProvider
            value={createLogger({ name: 'test', now: props.time.clock.now })}
          >
            <ConfigServiceProvider
              value={{ getApiUrl: () => 'https://api.example' }}
            >
              <SecureStorageStoreProvider value={props.store}>
                <AuthClientProvider port={stubAuthPort()}>
                  <OriginAvailabilityProvider value={props.origin}>
                    <SyncEngineProvider value={props.engine}>
                      <SpaceOpenRoomsStoreProvider>
                        <HeldRoom room={props.room} />
                        <SpaceRoomProvider spaceId={SPACE_ID}>
                          <props.Router>
                            {(route) => (
                              <SpaceRouteProviders
                                games={props.games}
                                outerErrors={props.outerErrors}
                              >
                                {route.children}
                              </SpaceRouteProviders>
                            )}
                          </props.Router>
                        </SpaceRoomProvider>
                      </SpaceOpenRoomsStoreProvider>
                    </SyncEngineProvider>
                  </OriginAvailabilityProvider>
                </AuthClientProvider>
              </SecureStorageStoreProvider>
            </ConfigServiceProvider>
          </LoggerProvider>
        </IdProvider>
      </TaskContext>
    </ClockProvider>
  );
}

const GAME_ID = 'crate-puzzle';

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

async function mountSpaceGames(options: {
  readonly online: boolean;
  readonly originPhase?: OriginAvailabilityPhase;
  readonly game: GameClientDefinition;
}) {
  const [games, setGames] = createSignal<readonly GameClientDefinition[]>([
    options.game,
  ]);
  const time = createHarnessClock();
  const origin = createOriginDouble(options.originPhase ?? 'available');
  const sync = createSpaceEngine(options.online);
  const browseState = createBrowse();
  const outerErrors: unknown[] = [];
  const room = await openHostSpaceRoom();
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(USER_ID),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const Router = createSpaceRouter(browseState.browse);

  const view = renderWithI18n(() => (
    <SpaceTestTree
      time={time}
      store={store}
      origin={origin.availability}
      engine={sync.engine}
      room={room}
      games={games()}
      outerErrors={outerErrors}
      Router={Router}
    />
  ));
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();
  await waitFor(() =>
    expect(
      screen
        .getByTestId(Handles.gameMenu(GAME_ID))
        .getAttribute('aria-disabled')
    ).not.toBe('true')
  );

  return {
    view,
    room,
    outerErrors,
    browse: browseState.current,
    setGames,
    setOnline: sync.setOnline,
    setOriginPhase: origin.setPhase,
  };
}

function deferredGame(
  load: () => Promise<{ readonly Menu: () => JSX.Element }>
): GameClientDefinition {
  const Menu = deferredComponent(load, 'Menu');
  return {
    id: GAME_ID,
    title: 'Crate Puzzle',
    caption: 'Push every crate onto a goal',
    players: 1,
    bots: false,
    MainMenu: () => <Menu />,
  };
}

test('an offline game module download failure stays inside the space and returns to games cleanly', async () => {
  const game = deferredGame(() =>
    Promise.reject(
      new Error(
        'Unable to preload CSS for https://app.example/assets/direction-pad-ZtL8uR6k.css'
      )
    )
  );
  const mounted = await mountSpaceGames({ online: false, game });

  fireEvent.click(screen.getByTestId(Handles.gameMenu(GAME_ID)));

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Back to games' })).toBeTruthy()
  );
  expect(mounted.outerErrors).toEqual([]);
  expect(screen.queryByTestId('root-crash')).toBeNull();
  expect(screen.getByTestId(Handles.spaceClose)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Back to games' }));
  await waitFor(() =>
    expect(screen.getByTestId(Handles.gameMenu(GAME_ID))).toBeTruthy()
  );
  expect(mounted.browse()).toEqual({ kind: 'list' });
});

test('retrying an offline module import failure opens the game once connected without crashing', async () => {
  let fail = true;
  const game = deferredGame(() =>
    fail
      ? Promise.reject(new TypeError('Importing a module script failed.'))
      : Promise.resolve({
          Menu: () => <Observation testId="game-ready">Game ready</Observation>,
        })
  );
  const mounted = await mountSpaceGames({
    online: true,
    originPhase: 'unavailable',
    game,
  });

  fireEvent.click(screen.getByTestId(Handles.gameMenu(GAME_ID)));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  );
  expect(mounted.outerErrors).toEqual([]);

  fail = false;
  mounted.setOriginPhase('available');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.outerErrors).toEqual([]);
});

test('online module download failures and ordinary errors still reach the root boundary', async () => {
  const onlineDownloadFail = deferredGame(() =>
    Promise.reject(new TypeError('Importing a module script failed.'))
  );
  const first = await mountSpaceGames({
    online: true,
    originPhase: 'available',
    game: onlineDownloadFail,
  });
  fireEvent.click(screen.getByTestId(Handles.gameMenu(GAME_ID)));
  await waitFor(() => expect(screen.getByTestId('root-crash')).toBeTruthy());
  expect(first.outerErrors).toHaveLength(1);
  cleanup();

  const bugFail = deferredGame(() =>
    Promise.reject(new Error('Unexpected game bug'))
  );
  const second = await mountSpaceGames({ online: false, game: bugFail });
  fireEvent.click(screen.getByTestId(Handles.gameMenu(GAME_ID)));
  await waitFor(() => expect(screen.getByTestId('root-crash')).toBeTruthy());
  expect(second.outerErrors).toHaveLength(1);
});

function readyGame(): GameClientDefinition {
  return deferredGame(() =>
    Promise.resolve({
      Menu: () => <Observation testId="game-ready">Game ready</Observation>,
    })
  );
}

async function pickBeforeSync(online: boolean) {
  const mounted = await mountSpaceGames({ online, game: readyGame() });
  mounted.room.setSynced(false);
  flush();
  fireEvent.click(screen.getByTestId(Handles.gameMenu(GAME_ID)));
  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.browse()).toEqual({ kind: 'game', game: GAME_ID });
  return mounted;
}

test('a game picked before the space room syncs opens at once and reaches the room once it syncs', async () => {
  const mounted = await pickBeforeSync(true);
  expect(mounted.room.selections).toEqual([]);
  mounted.room.setSynced(true);
  await waitFor(() => expect(mounted.room.selections).toEqual([GAME_ID]));
  await waitFor(() => expect(mounted.browse()).toEqual({ kind: 'room' }));
  expect(screen.getByTestId('game-ready')).toBeTruthy();
});

test('a game picked once the space room has synced goes straight to the room', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
  });

  fireEvent.click(screen.getByTestId(Handles.gameMenu(GAME_ID)));

  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.room.selections).toEqual([GAME_ID]);
  expect(mounted.browse()).toEqual({ kind: 'room' });
});

test('an offline choice reaches the local room before play and is not repeated on sync', async () => {
  const mounted = await pickBeforeSync(false);
  expect(mounted.room.selections).toEqual([GAME_ID]);
  mounted.room.setSynced(true);
  mounted.setOnline(true);
  await waitFor(() => expect(mounted.browse()).toEqual({ kind: 'room' }));
  expect(mounted.room.selections).toEqual([GAME_ID]);
});

test('a loaded game menu gains and loses related modes without reopening', async () => {
  let mounts = 0;
  const game: GameClientDefinition = {
    ...readyGame(),
    mode: { game: 'Crate Puzzle', name: 'Solo' },
    MainMenu: () => {
      mounts++;
      return <GameSetupMode activity="vs-bot" />;
    },
  };
  const mounted = await mountSpaceGames({ online: true, game });
  fireEvent.click(screen.getByTestId(Handles.gameMenu(GAME_ID)));
  await waitFor(() => expect(mounts).toBe(1));
  expect(screen.queryByRole('radiogroup')).toBeNull();
  mounted.setGames([
    game,
    {
      ...game,
      id: 'crate-duo',
      family: GAME_ID,
      mode: { game: 'Crate Puzzle', name: 'Duo' },
    },
  ]);
  flush();
  fireEvent.click(screen.getByTestId(Handles.gameModes));
  expect(screen.getByRole('option', { name: 'Duo' })).toBeTruthy();
  mounted.setGames([game]);
  flush();
  expect(screen.queryByTestId(Handles.gameModes)).toBeNull();
  expect(mounts).toBe(1);
  expect(mounted.outerErrors).toEqual([]);
});
