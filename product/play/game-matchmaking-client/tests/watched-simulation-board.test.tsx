import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createHarnessFrames } from '@platform/clock-shared/harness-frames';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { RoomClient } from '@platform/room-client/room-client';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import type { ClientTransport } from '@platform/room-shared/transport';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import type { GameFrameBoardProps } from '@platform/turn-game-shared/game-frame';
import type {
  GameRules,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { MultiplayerBoard } from '@product/game-matchmaking-client/multiplayer-board';
import type { OwnBoard } from '@product/game-matchmaking-client/use-own-board';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { MultiplayerGameChanged } from '@product/game-matchmaking-shared/match-room';
import {
  type ConfirmedSimulationFrame,
  useConfirmedSimulation,
} from '@product/game-session-client/confirmed-simulation';
import { createMatchRoomModule } from '@product/game-session-shared/simulation-match-input';
import { SimulationStateChanged } from '@product/game-simulation-shared/simulation-messages';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createMemo, createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import {
  frameFixture,
  MATCH,
  presentationFixture,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

function ownView(): OwnBoard {
  return {
    flipped: () => false,
    flip: () => undefined,
    moves: createMemo(() => []),
    earlier: () => null,
    shownPly: () => 0,
    chooseMove: () => undefined,
    stepBack: () => undefined,
    stepForward: () => undefined,
    goToStart: () => undefined,
    returnToCurrent: () => undefined,
  };
}

const unused = (name: string) => (): never => {
  throw new Error(`unexpected call to ${name}`);
};

const simRules: GameRules = {
  id: 'fixture',
  recognizes: () => true,
  initial: () => 'fixture:start',
  play: unused('play'),
  replay: unused('replay'),
  legal: () => [],
  moves: () => [],
  canWin: () => true,
};

const fakeSimulation: RegisteredSimulation = {
  timing: {
    tickRate: 30,
    snapshotRate: 30,
    maxCatchUpTicks: 6,
    maxQueuedInputs: 64,
    maxInputLeadTicks: 30,
  },
  initialize: () => ({}),
  step: (state) => state,
  parseInput: () => null,
  codec: { encode: () => 'fixture:encoded', decode: () => ({}) },
  result: () => null,
  presentation: {
    interpolate: (_prev, current) => current,
    settle: (state) => state,
  },
};

const simTurnGames: TurnGames = {
  games: [],
  forPosition: () => simRules,
  byId: () => simRules,
  turnsForPosition: () => undefined,
  simulation: (id) => (id === 'fixture' ? fakeSimulation : undefined),
  forControl: unused('forControl'),
  offers: () => false,
  capability: () => undefined,
};

function onlineSync(): SyncEngine {
  return fakeSyncEngine({
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
  });
}

function observingBoard() {
  const seen: (ConfirmedSimulationFrame | null)[] = [];
  function Board() {
    useConfirmedSimulation((frame) => seen.push(frame));
    return null;
  }
  const captured: GameFrameBoardProps[] = [];
  const frame = frameFixture({
    createBoard: (props) => {
      captured.push(props);
      return { Board, actions: () => [] };
    },
  });
  return {
    frame,
    seen,
    board: () => {
      const latest = captured.at(-1);
      if (latest === undefined) throw new Error('expected board props');
      return latest;
    },
  };
}

function mountSimulationBoard(
  myId: string,
  live?: Awaited<ReturnType<typeof liveRoom>>
) {
  const [game, setGame] = createSignal<MultiplayerGame>({
    ...MATCH,
    fen: 'fixture:tick-1',
  });
  const { clock, timers } = live ?? createHarnessClock();
  const [online, setOnline] = createSignal(true);
  const [owner, setOwner] = createSignal(myId);
  const { frame, seen, board } = observingBoard();
  renderWithI18n(() => (
    <TaskContext scope="content">
      <ModerationProvider rules={shippedModerationRules()}>
        <SyncEngineProvider value={onlineSync()}>
          <TurnGamesProvider
            rules={simTurnGames}
            presentations={[presentationFixture(frame)]}
          >
            <ClockProvider
              clock={clock}
              timers={timers}
              frame={createHarnessFrames({ clock, timers })}
            >
              <MultiplayerBoard
                game={game()}
                room={live?.room ?? null}
                myId={owner()}
                connected={online()}
                moving={false}
                syncKey={0}
                arrival={null}
                view={ownView()}
                ownSetup={null}
                ownHand={null}
                onMove={async () => undefined}
              />
            </ClockProvider>
          </TurnGamesProvider>
        </SyncEngineProvider>
      </ModerationProvider>
    </TaskContext>
  ));
  flush();
  return {
    board,
    setGame,
    setOnline,
    setOwner,
    seen,
  };
}

test('a watcher without a room renders watched simulation snapshots without a paused/stale simulation overlay', () => {
  const { board, setGame } = mountSimulationBoard('carol');
  expect(board().simulation).toBeUndefined();
  expect(board().position).toBe('fixture:tick-1');

  setGame({ ...MATCH, fen: 'fixture:tick-2' });
  flush();
  expect(board().simulation).toBeUndefined();
  expect(board().position).toBe('fixture:tick-2');
});

test('a seated player whose simulation room is not open yet keeps paused simulation controls', () => {
  const { board } = mountSimulationBoard('alice');
  expect(board().simulation?.paused).toBe(true);
});

function liveTransport() {
  const readers = new Set<(value: unknown) => void>();
  const deliver = (value: unknown) => {
    for (const reader of readers) reader(value);
  };
  const transport: ClientTransport = {
    isConnected: true,
    connect: () => {},
    destroy: () => {},
    sendJson: () => {},
    subscribe(read) {
      readers.add(read);
      return () => readers.delete(read);
    },
    onHandlers: () => () => {},
  };
  return { transport, deliver };
}

async function openLiveRoom() {
  const time = createHarnessClock();
  const { transport, deliver } = liveTransport();
  const topic = 'match-1';
  const keys = keyValueRoomClientKeywords(topic);
  let id = 0;
  const room = await RoomClient.open({
    ...time,
    topic,
    identity: 'alice',
    transport,
    storage: new KeyValueClientRoomStorage(
      new KvImplInMemory(),
      keys.committed,
      keys.queue
    ),
    module: createMatchRoomModule(simTurnGames),
    createId: () => String(++id),
  });
  const execution = {
    epoch: 'live',
    generation: 1,
    inputGeneration: 0,
    tick: 0,
    acknowledged: {},
    phase: 'running' as const,
    started: true,
    missing: [],
    expiresAt: null,
  };
  deliver({
    v: 1,
    kind: 'welcome',
    fromSeq: 0,
    lastSeq: 1,
    entries: [
      {
        seq: 1,
        event: MultiplayerGameChanged({ ...MATCH, execution }),
      },
    ],
  });
  await room.whenReady();
  return { room, deliver, execution, time };
}

async function liveRoom() {
  const { room, deliver, execution, time } = await openLiveRoom();
  return {
    ...time,
    room,
    advance(tick: number, epoch = 'live:0') {
      deliver({
        v: 1,
        kind: 'signal',
        payload: SimulationStateChanged({
          version: 1,
          epoch,
          tick,
          revision: tick + 1,
          state: 'from-room-' + tick,
          paused: false,
          acknowledged: {},
        }),
      });
      time.clock.advance(40);
      flush();
    },
    async finish() {
      const result = {
        ...MATCH,
        revision: MATCH.revision + 1,
        fen: 'final',
        outcome: 'black' as const,
      };
      const committed = new Promise<void>((resolve) => {
        const stop = room.confirmed.watch(() => {
          stop();
          resolve();
        });
      });
      deliver({
        v: 1,
        kind: 'committed',
        entries: [
          {
            seq: 2,
            event: MultiplayerGameChanged({
              ...result,
              execution: { ...execution, phase: 'completed', tick: 6 },
            }),
          },
        ],
      });
      await committed;
      return result;
    },
  };
}

test('the matched board sees accepted positions and the committed result before live controls disappear', async () => {
  const live = await liveRoom();
  try {
    const { seen, setGame, setOwner } = mountSimulationBoard('alice', live);
    live.advance(1);
    live.advance(2);
    live.advance(3, 'older:0');
    live.advance(4);
    expect(seen.at(-1)).toEqual({
      tick: 4,
      position: 'from-room-4',
      side: 'white',
      completed: false,
    });
    expect(seen.some((f) => f?.tick === 3)).toBe(false);
    setGame(await live.finish());
    flush();
    expect(seen.at(-1)).toEqual({
      tick: 6,
      position: 'final',
      side: 'white',
      completed: true,
    });
    expect(seen.filter((f) => f?.completed)).toHaveLength(1);
    setOwner('bob');
    flush();
    expect(seen.at(-1)).toBeNull();
  } finally {
    live.room.close();
  }
});

test.each(['spectator', 'disconnected', 'stale'] as const)(
  'a %s viewer cannot keep a confirmed match result',
  async (reason) => {
    const live = await liveRoom();
    try {
      const { seen, setOnline, setGame } = mountSimulationBoard(
        reason === 'spectator' ? 'carol' : 'alice',
        live
      );
      live.advance(1);
      live.advance(2);
      if (reason === 'disconnected') setOnline(false);
      if (reason === 'stale') live.clock.advance(5000);
      flush();
      if (reason !== 'spectator') expect(seen.at(-1)).toBeNull();
      setGame(await live.finish());
      flush();
      expect(seen.some((f) => f?.completed)).toBe(false);
      if (reason === 'spectator') expect(seen).toEqual([]);
    } finally {
      live.room.close();
    }
  }
);
