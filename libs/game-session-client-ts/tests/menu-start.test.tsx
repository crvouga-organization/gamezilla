import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { useGameSessionChoices } from '@libs/game-session-client-ts/use-game-session-choices';
import { useMenuStart } from '@libs/game-session-client-ts/use-menu-start';
import type {
  GameSessionChoice,
  GameSessionInput,
} from '@libs/game-session-shared-ts/game-session-choice';
import { newGameSession } from '@libs/game-session-shared-ts/game-session-state';
import { GameLaunchContext } from '@libs/spaces-client-ts/game-setup-mode';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { SessionState } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createMemo, createRoot, createSignal, flush } from 'solid-js';
import { frameProps, mountFrame } from './frame-fixture';

afterEach(cleanup);

type SyncValue = Parameters<typeof SyncEngineProvider>[0]['value'];
type StartModel = Parameters<typeof useMenuStart>[0]['model'];

function stubSyncEngine(online = true): SyncValue {
  const unused = (): never => {
    throw new Error('unused in menu-start test');
  };
  return {
    db: {
      connect: async () => undefined,
      disconnect: async () => undefined,
      query: async () => [],
      run: async () => ({ changes: 1, lastInsertRowid: 0 }),
      transaction: (body) =>
        body({
          connect: async () => undefined,
          disconnect: async () => undefined,
          query: async () => [],
          run: async () => ({ changes: 1, lastInsertRowid: 0 }),
          transaction: unused,
          prepare: unused,
        }),
      prepare: unused,
    },
    watch: unused,
    openQuery: unused,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: unused,
    subscribeQueries: unused,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online }),
      subscribe: () => () => undefined,
    },
    mutationOutcome: unused,
    mutationFeedback: unused,
    listRejections: unused,
    unheardRefusals: unused,
    pendingMutationCount: unused,
    wakeUploads: () => undefined,
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unused,
    blobs: { put: unused },
    cancelUnacceptedMutation: unused,
    registerMutationDrain: unused,
  };
}

function MenuStartProbe(props: {
  readonly model: StartModel;
  readonly launch: 'play' | 'local' | 'room' | undefined;
}) {
  const opening = useMenuStart({ model: props.model, mode: 'vs-human' });
  return <Observation testId="opening">{String(opening())}</Observation>;
}

test.each(['device', 'connection'])(
  'useMenuStart waits for %s readiness before opening the table',
  async (pending) => {
    const [checking, setChecking] = createSignal(pending === 'device');
    const [connected, setConnected] = createSignal(pending !== 'connection');
    let openedTables = 0;
    const { promise: pendingPromise, resolve: pendingOpen } =
      Promise.withResolvers<void>();

    const model: StartModel = {
      current: () => null,
      elsewhere: () => null,
      canCreate: () => true,
      quickStart: () => false,
      connected,
      entry: () => ({
        clock: false,
        levels: ['easy', 'medium', 'hard'],
        local: false,
      }),
      startBots: async () => undefined,
      challenge: async () => undefined,
      openTable: () => {
        openedTables += 1;
        return pendingPromise;
      },
    };

    renderWithI18n(() => (
      <SyncEngineProvider value={stubSyncEngine(true)}>
        <GameLaunchContext value={() => 'room'}>
          <SessionState
            value={{
              readOnly: false,
              content: null,
              get checking() {
                return checking();
              },
            }}
          >
            <MenuStartProbe model={model} launch="room" />
          </SessionState>
        </GameLaunchContext>
      </SyncEngineProvider>
    ));

    expect(screen.getByTestId('opening').textContent).toBe('true');
    expect(openedTables).toBe(0);

    setChecking(false);
    setConnected(true);
    flush();
    expect(openedTables).toBe(1);
    expect(screen.getByTestId('opening').textContent).toBe('true');

    pendingOpen();
    await waitFor(() =>
      expect(screen.getByTestId('opening').textContent).toBe('false')
    );
  }
);

test('useMenuStart skips immediately when offline or a current game already exists', () => {
  let calls = 0;
  const existingGame = newGameSession({
    id: 'existing',
    creator: 'alice',
    position: 'initial',
    mode: 'vs-human',
  });
  const idleModel = (hasCurrent: boolean): StartModel => ({
    current: () => (hasCurrent ? existingGame : null),
    elsewhere: () => null,
    canCreate: () => true,
    quickStart: () => false,
    connected: () => true,
    entry: () => ({ clock: false, levels: ['medium'], local: false }),
    startBots: async () => {
      calls += 1;
    },
    challenge: async () => {
      calls += 1;
    },
    openTable: async () => {
      calls += 1;
    },
  });

  renderWithI18n(() => (
    <SyncEngineProvider value={stubSyncEngine(false)}>
      <GameLaunchContext value={() => 'play'}>
        <MenuStartProbe model={idleModel(false)} launch="play" />
      </GameLaunchContext>
    </SyncEngineProvider>
  ));
  expect(screen.getByTestId('opening').textContent).toBe('false');
  cleanup();

  renderWithI18n(() => (
    <SyncEngineProvider value={stubSyncEngine(true)}>
      <GameLaunchContext value={() => 'play'}>
        <MenuStartProbe model={idleModel(true)} launch="play" />
      </GameLaunchContext>
    </SyncEngineProvider>
  ));
  expect(screen.getByTestId('opening').textContent).toBe('false');
  expect(calls).toBe(0);
});

test('PlayBotsScreenView Change options preserves selected hard difficulty', () => {
  const chosen: GameSessionInput[] = [];
  mountFrame(
    () =>
      frameProps({
        phase: 'none',
        status: null,
        viewerSide: null,
        play: FRAME_NO_PLAY,
        record: null,
        entry: {
          clock: false,
          levels: ['easy', 'medium', 'hard'],
          local: false,
        },
        onChoose: async (input) => {
          chosen.push(input);
        },
      }),
    390,
    'vs-bot'
  );

  fireEvent.click(screen.getByText('Hard'));
  fireEvent.click(screen.getByTestId('game-session-create'));
  expect(chosen).toEqual([
    { operation: 'create', mode: 'vs-bot', difficulty: 'hard' },
  ]);
});

test('useGameSessionChoices forwards selected hard difficulty on create', async () => {
  const sent: GameSessionChoice[] = [];
  const { choices, dispose } = createRoot((close) => ({
    dispose: close,
    choices: useGameSessionChoices({
      myId: () => 'alice',
      gameId: () => 'reference-game',
      current: () => null,
      latest: () => null,
      privateSetup: {
        has: () => false,
        draft: createMemo(() => ''),
        complete: () => true,
      },
      send: async (choice) => {
        sent.push(choice);
        return 'new-game-id';
      },
    }),
  }));
  try {
    await choices.choose({
      operation: 'create',
      mode: 'vs-bot',
      difficulty: 'hard',
    });
    expect(sent).toEqual([
      {
        operation: 'create',
        mode: 'vs-bot',
        difficulty: 'hard',
        game: 'reference-game',
        gameId: null,
        revision: 0,
      },
    ]);
  } finally {
    dispose();
  }
});
