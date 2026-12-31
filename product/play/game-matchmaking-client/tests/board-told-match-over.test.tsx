import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameFrameBoardProps } from '@platform/turn-game-shared/game-frame';
import { MultiplayerBoard } from '@product/game-matchmaking-client/multiplayer-board';
import type { OwnBoard } from '@product/game-matchmaking-client/use-own-board';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { cleanup } from '@solidjs/testing-library';
import { createMemo, createSignal, flush } from 'solid-js';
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

function mountMatch(myId = 'alice') {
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
<<<<<<< HEAD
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
||||||| parent of 5442bc49a1 (Enable live chess premoves, accessible marks and synced board and sound controls)
        <TurnGamesProvider
          rules={fixtureTurnGames()}
          presentations={[presentationFixture(frame)]}
        >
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
        </TurnGamesProvider>
=======
        <TurnGamesProvider
          rules={fixtureTurnGames()}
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
              view={view}
              ownSetup={null}
              ownHand={null}
              onMove={async () => undefined}
            />
          </ClockProvider>
        </TurnGamesProvider>
>>>>>>> 5442bc49a1 (Enable live chess premoves, accessible marks and synced board and sound controls)
      );
    },
    { alice: 'alice', bob: 'bob' }
  );
  return { boards, setGame };
}

test('an online match tells its board that the game is over when the rival resigns', () => {
  const { boards, setGame } = mountMatch();
  expect(boards.at(-1)?.finalPosition).toBeUndefined();
  setGame({ ...MATCH, outcome: 'white', reason: 'resignation', turn: '' });
  flush();
  expect(boards.at(-1)?.position).toBe(MATCH.fen);
  expect(boards.at(-1)?.finalPosition).toBe(MATCH.fen);
});

test('a waiting seat can plan without submitting until the clock runs out', () => {
  const { boards, setGame } = mountMatch('bob');
  expect(boards.at(-1)?.interactive).toBe(false);
  expect(boards.at(-1)?.livePlayer).toBe('black');
  setGame({ ...MATCH, outcome: 'black', reason: 'timeout', turn: '' });
  flush();
  expect(boards.at(-1)?.livePlayer).toBeNull();
  expect(boards.at(-1)?.interactive).toBe(false);
});

test('a watcher never receives a planning seat', () => {
  const { boards } = mountMatch('carol');
  expect(boards.at(-1)?.livePlayer).toBeNull();
});
