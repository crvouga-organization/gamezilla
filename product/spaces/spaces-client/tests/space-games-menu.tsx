import { expect } from 'bun:test';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { OriginAvailability } from '@platform/http-client-shared/origin-availability';
import { OriginAvailabilityProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createLogger } from '@platform/logger-shared/logger';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
import {
  FeedbackRecorder,
  NavigationSession,
  TaskContext,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  type GameOutline,
  GameOutlinesContext,
} from '@product/spaces-client/game-registry-source';
import { GamesMainMenu } from '@product/spaces-client/games-main-menu';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';
import { SpaceModuleProvider } from '@product/spaces-client/space-module-context';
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
import type {
  GameClientDefinition,
  GameDefinition,
} from '@product/spaces-shared/game';
import {
  GamesRoomAttr,
  type SelectedGameId,
  SelectGame,
} from '@product/spaces-shared/games';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Errored, flush } from 'solid-js';
import { openSpaceRoom, watchTestRoom } from './open-space-room';
import { createOriginDouble, type OriginDoublePhase } from './origin-double';
import { stubAuthPort } from './stub-auth-port';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

export const SPACE_ID = '33333333-3333-4333-8333-333333333333';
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

async function openHostSpaceRoom(chosen: SelectedGameId = null) {
  const base = await openSpaceRoom(SPACE_ID);
  const baseSnapshot = base.state.read;
  const baseDispatch = base.command.bind(base);
  let selected = chosen;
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

function createSpaceEngine(initialOnline: boolean, hostId: string) {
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
              host_id: hostId,
              host_account_id: hostId,
              host_member_id: hostId,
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
  readonly outlines: readonly GameOutline[];
  readonly outerErrors: unknown[];
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <NavigationSession history="memory">
      <SpacesNavProvider>
        <GameOutlinesContext value={props.outlines}>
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
        </GameOutlinesContext>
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
  readonly outlines: readonly GameOutline[];
  readonly outerErrors: unknown[];
  readonly Router: ReturnType<typeof createRouter>;
}): JSX.Element {
  return (
    <ClockProvider clock={props.time.clock} timers={props.time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <InteractionHost scope="recovery">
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
                                  outlines={props.outlines}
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
        </InteractionHost>
      </TaskContext>
    </ClockProvider>
  );
}

export const GAME_ID = 'crate-puzzle';

function createSpaceRouter(browse: StoredBrowse, search = '') {
  const history = memoryHistory();
  history.set({ value: `/space/${SPACE_ID}${search}` });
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

async function listOrLinkShown(search: string | undefined): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();
  if (search !== undefined) return;
  await waitFor(() =>
    expect(
      screen
        .getByTestId(Handles.gameMenu(GAME_ID))
        .getAttribute('aria-disabled')
    ).not.toBe('true')
  );
}

function signedInStore(): SecureStorageStore {
  return new SecureStorageStore({
    getItem: () => Promise.resolve(USER_ID),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
}

export async function mountSpaceGames(options: {
  readonly online: boolean;
  readonly originPhase?: OriginDoublePhase;
  readonly game: GameClientDefinition;
  readonly outlines?: readonly GameOutline[];
  readonly search?: string;
  readonly openedBy?: string;
  readonly rules?: readonly GameDefinition[];
}) {
  const [games, setGames] = createSignal<readonly GameClientDefinition[]>(
    options.outlines === undefined ? [options.game] : []
  );
  const time = createHarnessClock();
  const origin = createOriginDouble(options.originPhase ?? 'available');
  const sync = createSpaceEngine(options.online, options.openedBy ?? USER_ID);
  const browseState = createBrowse();
  const outerErrors: unknown[] = [];
  const room = await openHostSpaceRoom(
    options.openedBy === undefined ? null : options.game.id
  );
  const store = signedInStore();
  const Router = createSpaceRouter(browseState.browse, options.search);
  const cues: UiCue[] = [];
  const spaceModule = createSpaceModule(
    assertRoomModuleName('space'),
    options.rules ?? [],
    { now: time.clock.now, random: () => 0, authority: false }
  );
  const view = renderWithI18n(() => (
    <FeedbackRecorder record={(cue) => cues.push(cue)}>
      <SpaceModuleProvider value={spaceModule}>
        <SpaceTestTree
          time={time}
          store={store}
          origin={origin.availability}
          engine={sync.engine}
          room={room}
          games={games()}
          outlines={options.outlines ?? []}
          outerErrors={outerErrors}
          Router={Router}
        />
      </SpaceModuleProvider>
    </FeedbackRecorder>
  ));
  await listOrLinkShown(
    options.search ?? (options.openedBy === undefined ? undefined : 'opened')
  );

  return {
    view,
    cues,
    room,
    outerErrors,
    browse: browseState.current,
    setGames,
    setOnline: sync.setOnline,
    setOriginPhase: origin.setPhase,
  };
}

export function deferredGame(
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

export function readyGame(): GameClientDefinition {
  return deferredGame(() =>
    Promise.resolve({
      Menu: () => <Observation testId="game-ready">Game ready</Observation>,
    })
  );
}
