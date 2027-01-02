import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { Journey } from '@platform/ui-semantic-client/semantic-page';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProviderCore } from '@product/auth-client/auth-modals-context';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  type QuickPlayGame,
  QuickPlayGamesContext,
} from '@product/quick-play-client/quick-play-games';
import { EnsureGamesLoadedContext } from '@product/spaces-client/game-registry-source';
import { HostingAccount } from '@product/spaces-client/hosting-invite';
import { LeaveSpaceModalProvider } from '@product/spaces-client/leave-space-modal-provider';
import LobbyGames from '@product/spaces-client/lobby-games';
import {
  createQuickMatchVisit,
  QuickMatchContext,
} from '@product/spaces-client/quick-match-visit';
import { SpacesScreen } from '@product/spaces-client/spaces-screen';
import { StopSpaceModalProvider } from '@product/spaces-client/stop-space-modal-provider';
import { preloadStartSpaceMutation } from '@product/spaces-client/use-start-space';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, type ParentProps, Show } from 'solid-js';
import { paintedFrame } from './painted-frame';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

beforeAll(preloadStartSpaceMutation);
afterEach(cleanup);

const ME = '0b8f6c52-6a0b-4d9e-9c3e-2f1f5d0a7c11';
const GAMES: readonly QuickPlayGame[] = [
  {
    id: 'draughts',
    name: 'Draughts',
    alsoCalled: 'checkers',
    goal: 'Capture the other pieces.',
    kinds: ['computer', 'person', 'puzzle'],
  },
  {
    id: 'discs',
    name: 'Discs',
    alsoCalled: 'four in line',
    goal: 'Line up four discs.',
    kinds: ['computer', 'person'],
    online: { players: 2, pace: 'clock' },
  },
];

function MatchVisits(props: ParentProps) {
  const visit = createQuickMatchVisit();
  return <QuickMatchContext value={visit}>{props.children}</QuickMatchContext>;
}

function fakeAuthPort(): AuthClientPort {
  const unused = (): never => {
    throw new Error('auth is not used by this test');
  };
  return {
    provider: 'better-auth',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
    signIn: unused,
    requestEmailLink: unused,
    signInWithEmailLink: unused,
    signOut: unused,
    signOutEverywhere: unused,
    listIdentities: unused,
    prepareLink: unused,
    linkProvider: unused,
    unlinkProvider: unused,
    createSeparateAccount: unused,
    getFreshToken: unused,
  };
}

type LobbyOptions = {
  readonly synchronized?: boolean;
  readonly readingHostedSpace?: boolean;
  readonly created?: Promise<void>;
};

function createLobbyStorage() {
  const stored: Record<string, string> = {
    [LAST_LOCAL_ACCOUNT_ID_KEY]: ME,
    [SESSION_TOKEN_KEY]: 'session-token',
  };
  return new SecureStorageStore({
    getItem: async (key: string) => stored[key] ?? null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
}

function createLobbyEnvironment(mutations: string[], options: LobbyOptions) {
  const [active, setActive] = createSignal(true);
  const [hostedReady, setHostedReady] = createSignal(
    !options.readingHostedSpace
  );
  const mutationClient: MutationClient = {
    query: async () => [],
    drain: async () => undefined,
    mutate: async (mutation) => {
      mutations.push(mutation.name);
      await options.created;
      return { ok: true, mutationId: 'mut-1' };
    },
  };
  const engine = syncEngineDouble({
    watch: watchRows(({ sql }) => ({
      rows: () => [],
      hydrated: sql.includes('SELECT id FROM spaces')
        ? hostedReady
        : () => true,
      subscribe: () => () => undefined,
    })),
    subscribeQuery: () => settledQuerySubscription(),
    subscribeQueries: () => ({
      ready: Promise.resolve(true),
      unsubscribe: () => undefined,
    }),
    unheardRefusals: () => answeredEmpty(),
  });
  const history = memoryHistory();
  const loadGames = mock();
  const Router = createRouter({
    history,
    routes: [
      {
        path: '/',
        component: () => {
          const [view, setView] = createSignal<'spaces' | 'explore'>('spaces');
          return (
            <QuickPlayGamesContext value={() => GAMES}>
              <EnsureGamesLoadedContext value={loadGames}>
                <ScreenActivityContext value={{ active }}>
                  <SampleAction
                    testId={Handles.spacesActiveTab}
                    run={() => setView('spaces')}
                  >
                    Spaces
                  </SampleAction>
                  <SampleAction
                    testId={Handles.spacesGamesTab}
                    run={() => setView('explore')}
                  >
                    Games
                  </SampleAction>
                  <Show
                    when={view() === 'spaces'}
                    fallback={<LobbyGames games={GAMES} />}
                  >
                    <SpacesScreen />
                  </Show>
                </ScreenActivityContext>
              </EnsureGamesLoadedContext>
            </QuickPlayGamesContext>
          );
        },
      },
      { path: '/space/:spaceId', component: () => null },
    ],
  });
  return {
    mutationClient,
    engine,
    storage: createLobbyStorage(),
    Router,
    history,
    loadGames,
    setActive,
    setHostedReady,
  };
}

function mountSpacesScreen(options: LobbyOptions = {}) {
  const { clock, timers } = createHarnessClock();
  const { lifecycle } = createControllableLifecycle();
  const painted = paintedFrame();
  const mutations: string[] = [];
  const env = createLobbyEnvironment(mutations, options);
  const frame = options.synchronized === false ? undefined : painted.port;
  const { unmount } = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext scope="messages" viewport={{ width: 390, height: 844 }}>
        <SecureStorageStoreProvider value={env.storage}>
          <AuthClientProvider port={fakeAuthPort()}>
            <IdProvider createId={() => 'space-1'} random={() => 0.5}>
              <MutationClientContext value={env.mutationClient}>
                <SyncEngineProvider value={env.engine}>
                  <LoggerProvider value={createNoopLogger()}>
                    <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
                      <AuthModalsProviderCore
                        signInModal={() => null}
                        signOutModal={() => null}
                        recoveryCodeDialog={() => null}
                        usePasskeyLabel={() => () => ''}
                      >
                        <MatchVisits>
                          <env.Router>
                            {(page) => (
                              <Journey history="local">
                                <AppLifecycleProvider value={lifecycle}>
                                  <HostingAccount>
                                    <StopSpaceModalProvider>
                                      <LeaveSpaceModalProvider>
                                        {page.children}
                                      </LeaveSpaceModalProvider>
                                    </StopSpaceModalProvider>
                                  </HostingAccount>
                                </AppLifecycleProvider>
                              </Journey>
                            )}
                          </env.Router>
                        </MatchVisits>
                      </AuthModalsProviderCore>
                    </ConfigServiceProvider>
                  </LoggerProvider>
                </SyncEngineProvider>
              </MutationClientContext>
            </IdProvider>
          </AuthClientProvider>
        </SecureStorageStoreProvider>
      </TaskContext>
    </ClockProvider>
  ));
  flush();

  const paintThenRun = async () => {
    painted.paint();
    clock.advance(0);
    flush();
    await flushAsync();
  };

  return { ...env, clock, mutations, paintThenRun, unmount };
}

const MOST_TURNS_BEFORE_IT_SETTLES = 100;

async function flushAsync(): Promise<void> {
  for (let i = 0; i < MOST_TURNS_BEFORE_IT_SETTLES; i += 1) {
    await Promise.resolve();
  }
  flush();
}

test('tapping New space paints before starting the space mutation', async () => {
  const rig = mountSpacesScreen();
  const button = screen.getByTestId(Handles.spaceStart);

  fireEvent.click(button);
  flush();
  await flushAsync();

  expect(rig.mutations).toEqual([]);

  await rig.paintThenRun();
  await flushAsync();

  expect(rig.mutations).toEqual(['startSpace']);
});

test('returning to Spaces shows the same pending creation until it opens', async () => {
  const created = Promise.withResolvers<void>();
  const rig = mountSpacesScreen({ created: created.promise });
  await rig.paintThenRun();
  fireEvent.click(screen.getByTestId(Handles.spaceStart));
  await rig.paintThenRun();
  rig.setActive(false);
  flush();
  rig.clock.advance(500);
  flush();
  rig.setActive(true);
  flush();
  expect(screen.getByTestId(Handles.spaceStart)).toHaveAttribute(
    'aria-busy',
    'true'
  );
  created.resolve();
  await flushAsync();
  await rig.paintThenRun();
  expect(rig.mutations).toEqual(['startSpace']);
  expect(rig.history.get()).toBe('/space/space-1');
});

test('daily puzzles opens only from Puzzles and never starts a space', async () => {
  const rig = mountSpacesScreen();
  await rig.paintThenRun();
  fireEvent.click(await screen.findByTestId(Handles.spacesGamesTab));
  await screen.findByTestId('browse-mode-puzzle');
  expect(screen.queryByTestId('daily-puzzles-entry')).toBeNull();
  fireEvent.click(screen.getByTestId('browse-mode-puzzle'));
  fireEvent.click(await screen.findByTestId('daily-puzzles-entry'));
  await rig.paintThenRun();
  expect(rig.history.get()).toBe('/daily');
  expect(rig.mutations).toEqual([]);
});

test.each([
  ['Bots', 'computer'],
  ['Online', 'person'],
  ['Puzzles', 'puzzle'],
] as const)(
  'Games waits for the first %s choice and one paint before starting exactly one space',
  async (label, kind) => {
    const rig = mountSpacesScreen();
    await rig.paintThenRun();
    fireEvent.click(await screen.findByTestId(Handles.spacesGamesTab));
    fireEvent.click(await screen.findByText(label));
    await rig.paintThenRun();
    expect(rig.loadGames).not.toHaveBeenCalled();
    expect(rig.mutations).toEqual([]);
    const game = screen.getByTestId('browse-game-draughts');
    fireEvent.click(game);
    fireEvent.click(game);
    await flushAsync();
    expect(rig.loadGames).not.toHaveBeenCalled();
    expect(rig.mutations).toEqual([]);
    await rig.paintThenRun();
    expect(rig.loadGames).toHaveBeenCalledTimes(1);
    expect(rig.mutations).toEqual(['startSpace']);
    await rig.paintThenRun();
    expect(rig.history.get()).toBe(`/space/space-1?game=draughts&play=${kind}`);
  }
);

test.each(['Settings', 'Bots', 'Filter only', 'Repeat'] as const)(
  'honors %s during space creation without starting two spaces',
  async (choice) => {
    const created = Promise.withResolvers<void>();
    const rig = mountSpacesScreen({ created: created.promise });
    await rig.paintThenRun();
    fireEvent.click(await screen.findByTestId(Handles.spacesGamesTab));
    fireEvent.click(await screen.findByText('Online'));
    await rig.paintThenRun();
    const play = () => screen.getByTestId('browse-game-discs');
    fireEvent.click(play());
    await rig.paintThenRun();
    expect(rig.mutations).toEqual(['startSpace']);
    if (choice === 'Bots' || choice === 'Filter only')
      fireEvent.click(await screen.findByText('Bots'));
    if (choice === 'Settings')
      fireEvent.click(screen.getByTestId('match-settings-discs'));
    if (choice === 'Bots' || choice === 'Repeat') fireEvent.click(play());
    await rig.paintThenRun();
    created.resolve();
    await rig.paintThenRun();
    await rig.paintThenRun();
    expect(rig.mutations).toEqual(['startSpace']);
    const destination = '/space/space-1?game=discs&play=';
    if (choice === 'Filter only') expect(rig.history.get()).toBe('/');
    else if (choice === 'Repeat')
      expect(rig.history.get()).toStartWith(destination + 'person&visit=');
    else
      expect(rig.history.get()).toBe(
        destination + (choice === 'Bots' ? 'computer' : 'person')
      );
  }
);

test('a slow space handoff explains expiry and a fresh tap can still use the pending space', async () => {
  const created = Promise.withResolvers<void>();
  const rig = mountSpacesScreen({ created: created.promise });
  await rig.paintThenRun();
  fireEvent.click(await screen.findByTestId(Handles.spacesGamesTab));
  fireEvent.click(await screen.findByText('Online'));
  await rig.paintThenRun();
  const play = () => screen.getByTestId('browse-game-discs');
  fireEvent.click(play());
  await rig.paintThenRun();
  rig.clock.advance(15_000);
  await rig.paintThenRun();
  expect(
    screen.getByText("Search didn't start in time. Choose a game to try again.")
  ).toBeVisible();
  expect(rig.history.get()).toBe('/');
  fireEvent.click(play());
  await rig.paintThenRun();
  created.resolve();
  await rig.paintThenRun();
  await rig.paintThenRun();
  expect(rig.mutations).toEqual(['startSpace']);
  expect(rig.history.get()).toStartWith(
    '/space/space-1?game=discs&play=person&visit='
  );
});

test('an expired Online choice cannot open manual settings after a slow handoff', async () => {
  const rig = mountSpacesScreen({ readingHostedSpace: true });
  await rig.paintThenRun();
  fireEvent.click(await screen.findByTestId(Handles.spacesGamesTab));
  fireEvent.click(await screen.findByText('Online'));
  await rig.paintThenRun();
  fireEvent.click(screen.getByTestId('browse-game-discs'));
  await rig.paintThenRun();
  rig.clock.advance(15_000);
  rig.setHostedReady(true);
  await rig.paintThenRun();
  await rig.paintThenRun();
  expect(rig.mutations).toEqual([]);
  expect(rig.history.get()).toBe('/');
});

test('leaving Games before paint cancels the pending choice', async () => {
  const rig = mountSpacesScreen();
  await rig.paintThenRun();
  fireEvent.click(await screen.findByTestId(Handles.spacesGamesTab));
  fireEvent.click(await screen.findByTestId('browse-game-draughts'));
  fireEvent.click(screen.getByTestId(Handles.spacesActiveTab));
  await rig.paintThenRun();
  expect(rig.loadGames).not.toHaveBeenCalled();
  expect(rig.mutations).toEqual([]);
  expect(screen.getByTestId(Handles.spaceStart)).toBeVisible();
});

async function chooseGame(options: LobbyOptions = {}) {
  const rig = mountSpacesScreen(options);
  await rig.paintThenRun();
  fireEvent.click(await screen.findByTestId(Handles.spacesGamesTab));
  const game = await screen.findByTestId('browse-game-draughts');
  fireEvent.click(game);
  return { ...rig, game };
}

test('switching app tabs before paint cancels a choice on the retained Games screen', async () => {
  const rig = await chooseGame();
  rig.setActive(false);
  flush();
  await rig.paintThenRun();
  expect(rig.loadGames).not.toHaveBeenCalled();
  expect(rig.mutations).toEqual([]);
  expect(rig.game.isConnected).toBe(true);
});

test('returning to Games while hosted spaces load requires a new choice', async () => {
  const rig = await chooseGame({ readingHostedSpace: true });
  await rig.paintThenRun();
  expect(rig.loadGames).toHaveBeenCalledTimes(1);
  expect(rig.mutations).toEqual([]);
  rig.setActive(false);
  flush();
  rig.setActive(true);
  flush();
  rig.setHostedReady(true);
  flush();
  await rig.paintThenRun();
  expect(rig.mutations).toEqual([]);
  fireEvent.click(rig.game);
  await rig.paintThenRun();
  await rig.paintThenRun();
  expect(rig.mutations).toEqual(['startSpace']);
  expect(rig.history.get()).toBe('/space/space-1?game=draughts&play=computer');
});

test('a space created after switching app tabs does not take the player back', async () => {
  const created = Promise.withResolvers<void>();
  const rig = await chooseGame({ created: created.promise });
  await rig.paintThenRun();
  expect(rig.mutations).toEqual(['startSpace']);
  rig.setActive(false);
  flush();
  created.resolve();
  await flushAsync();
  await rig.paintThenRun();
  expect(rig.history.get()).toBe('/');
});

test('a failed start is reported only for the current visit to Games', async () => {
  const created = Promise.withResolvers<void>();
  const rig = await chooseGame({ created: created.promise });
  await rig.paintThenRun();
  rig.setActive(false);
  flush();
  rig.setActive(true);
  flush();
  created.reject(new Error('creation failed'));
  await flushAsync();
  expect(screen.queryByText("Couldn't start a game")).toBeNull();

  fireEvent.click(rig.game);
  await rig.paintThenRun();
  expect(rig.mutations).toEqual(['startSpace', 'startSpace']);
  expect(screen.getByText("Couldn't start a game")).toBeVisible();
  expect(rig.history.get()).toBe('/');
});

test.each(['before', 'after'] as const)(
  'a new choice after returning uses the space created %s the next paint',
  async (completion) => {
    const created = Promise.withResolvers<void>();
    const rig = await chooseGame({ created: created.promise });
    await rig.paintThenRun();
    expect(rig.mutations).toEqual(['startSpace']);
    rig.setActive(false);
    flush();
    rig.setActive(true);
    flush();
    fireEvent.click(screen.getByText('Online'));
    fireEvent.click(screen.getByTestId('browse-game-draughts'));
    if (completion === 'after') await rig.paintThenRun();
    created.resolve();
    await flushAsync();
    await rig.paintThenRun();
    await rig.paintThenRun();
    expect(rig.mutations).toEqual(['startSpace']);
    expect(rig.history.get()).toBe('/space/space-1?game=draughts&play=person');
  }
);

test('leaving the lobby before paint cancels a deferred New space start', async () => {
  const rig = mountSpacesScreen();
  fireEvent.click(screen.getByTestId(Handles.spaceStart));
  flush();

  rig.unmount();
  await rig.paintThenRun();
  await flushAsync();

  expect(rig.mutations).toEqual([]);
});

test('New space starts at once where no frame port is synchronized with paint', async () => {
  const rig = mountSpacesScreen({ synchronized: false });
  fireEvent.click(screen.getByTestId(Handles.spaceStart));
  flush();
  await flushAsync();

  expect(rig.mutations).toEqual(['startSpace']);
});

test('SpacesScreen paints the directory header and action before mounting the lobby list', async () => {
  const rig = mountSpacesScreen();
  await flushAsync();
  expect(screen.getByTestId(Handles.spaceStart)).toBeTruthy();
  expect(screen.queryByTestId(Handles.spacesListReady)).toBeNull();
  expect(screen.queryByText('Loading your spaces…')).toBeNull();

  await rig.paintThenRun();
  await flushAsync();
  expect(screen.getByTestId(Handles.spacesListReady)).toBeTruthy();

  rig.unmount();
  const unsynced = mountSpacesScreen({ synchronized: false });
  await flushAsync();
  expect(screen.getByTestId(Handles.spacesListReady)).toBeTruthy();
  unsynced.unmount();
});
