import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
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

function mountSimulationBoard(myId: string) {
  const [game, setGame] = createSignal<MultiplayerGame>({
    ...MATCH,
    fen: 'fixture:tick-1',
  });
  const { clock, timers } = createHarnessClock();
  const captured: GameFrameBoardProps[] = [];
  const frame = frameFixture({
    createBoard: (props) => {
      captured.push(props);
      return { Board: () => null, actions: () => [] };
    },
  });
  renderWithI18n(() => (
    <TaskContext scope="content">
      <ModerationProvider rules={shippedModerationRules()}>
        <SyncEngineProvider value={onlineSync()}>
          <TurnGamesProvider
            rules={simTurnGames}
            presentations={[presentationFixture(frame)]}
          >
            <ClockProvider clock={clock} timers={timers}>
              <MultiplayerBoard
                game={game()}
                room={null}
                myId={myId}
                connected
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
    board: () => {
      const latest = captured.at(-1);
      if (latest === undefined) throw new Error('expected board props');
      return latest;
    },
    setGame,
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
