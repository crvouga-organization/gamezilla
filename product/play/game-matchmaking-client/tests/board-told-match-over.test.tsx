import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameFrameBoardProps } from '@platform/turn-game-shared/game-frame';
import {
  type VisibleTurn,
  VisibleTurnSlot,
} from '@product/app-module-client/device-notices-slot';
import { MultiplayerBoard } from '@product/game-matchmaking-client/multiplayer-board';
import type { OwnBoard } from '@product/game-matchmaking-client/use-own-board';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { cleanup } from '@solidjs/testing-library';
import { createMemo, createSignal, flush, onCleanup } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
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

test('a daily board keeps opponent safety available when the turn changes', () => {
  const daily = { ...MATCH, time_control: '1d' };
  const [game, setGame] = createSignal(daily);
  const { clock, timers } = createHarnessClock();
  const visible = new Set<VisibleTurn>();
  function TrackTurn(turn: VisibleTurn) {
    visible.add(turn);
    onCleanup(() => visible.delete(turn));
    return null;
  }
  const board = renderMatchFrame(
    frameFixture(),
    () => (
      <ClockProvider clock={clock} timers={timers}>
        <VisibleTurnSlot value={TrackTurn}>
          <MultiplayerBoard
            game={game()}
            room={null}
            myId="alice"
            connected
            moving={false}
            syncKey={0}
            arrival={null}
            view={ownView()}
            ownSetup={null}
            ownHand={null}
            onMove={async () => undefined}
            onSafety={async () => undefined}
          />
        </VisibleTurnSlot>
      </ClockProvider>
    ),
    { alice: 'alice', bob: 'bob' }
  );
  expect([...visible]).toEqual([
    { gameId: MATCH.id, revision: MATCH.revision },
  ]);
  expect(board.getByTestId('player-safety-bob')).toBeInTheDocument();
  expect(board.queryByTestId('player-safety-alice')).toBeNull();
  setGame({ ...daily, turn: 'bob', revision: MATCH.revision + 1 });
  flush();
  expect(visible.size).toBe(0);
  expect(board.getByTestId('player-safety-bob')).toBeInTheDocument();
});

test('an online match tells its board that the game is over when the rival resigns', () => {
  const [game, setGame] = createSignal<MultiplayerGame>(MATCH);
  const { clock, timers } = createHarnessClock();
  const boards: GameFrameBoardProps[] = [];
  const frame = frameFixture({
    createBoard: (props) => {
      boards.push(props);
      return { Board: () => null, actions: () => [] };
    },
  });
  renderMatchFrame(
    frame,
    () => {
      const view = ownView();
      return (
        <ClockProvider clock={clock} timers={timers}>
          <MultiplayerBoard
            game={game()}
            room={null}
            myId="alice"
            connected
            moving={false}
            syncKey={0}
            arrival={null}
            view={view}
            ownSetup={null}
            ownHand={null}
            onMove={async () => undefined}
          />
        </ClockProvider>
      );
    },
    { alice: 'alice', bob: 'bob' }
  );
  expect(boards.at(-1)?.finalPosition).toBeUndefined();
  setGame({ ...MATCH, outcome: 'white', reason: 'resignation', turn: '' });
  flush();
  expect(boards.at(-1)?.position).toBe(MATCH.fen);
  expect(boards.at(-1)?.finalPosition).toBe(MATCH.fen);
});
