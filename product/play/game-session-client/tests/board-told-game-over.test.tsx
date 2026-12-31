import { afterEach, expect, test } from 'bun:test';
import type { GameFrameBoardProps } from '@platform/turn-game-shared/game-frame';
import { useFrameBoard } from '@product/game-session-client/game-frame-play';
import {
  type GameSessionReview,
  useGameSessionReview,
} from '@product/game-session-client/use-game-session-review';
import { finishGameSession } from '@product/game-session-shared/game-session-play';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createMemo, flush, type SourceAccessor } from 'solid-js';
import {
  fixturePresentation,
  pendingFrameModel,
  renderPendingFrame,
} from './frame-pending-status-fixture';
import { replayHost } from './replay-host';
import { turns } from './review-fixture';

afterEach(cleanup);

const none = () => null;

function nothing(): SourceAccessor<string | null> {
  return createMemo<string | null>(none);
}

function played(game: GameSession, moves: string): GameSession {
  return {
    ...game,
    fen: `fixture:${moves || '0'}`,
    moves: [...moves].map((uci) => ({ uci, san: uci.toUpperCase() })),
  };
}

function idleSimulation() {
  return {
    active: () => false,
    position: nothing(),
    controls: () => ({
      paused: false,
      stale: false,
      sides: [],
      onInput: () => undefined,
      onRelease: () => undefined,
    }),
  };
}

function tableWithBoard(moves: string) {
  const table = pendingFrameModel();
  const { current } = table.model;
  const game = played(table.initial, moves);
  table.setCurrent(game);
  const boards: GameFrameBoardProps[] = [];
  const reviews: GameSessionReview[] = [];
  function Table() {
    const games = createMemo(() => ({
      current: current(),
      history: [],
      elsewhere: null,
    }));
    const review = useGameSessionReview({ current, games });
    reviews.push(review);
    const board = useFrameBoard(
      {
        ...table.model,
        ownHand: nothing(),
        ownCommitment: nothing(),
        choose: async () => undefined,
        privateSetup: { own: nothing() },
        simulation: idleSimulation(),
      },
      review,
      none,
      none
    );
    return <>{board.session()?.Board()}</>;
  }
  const createBoard = (props: GameFrameBoardProps) => {
    boards.push(props);
    return { Board: none, actions: () => [] };
  };
  const frame = { ...fixturePresentation.frame, createBoard };
  renderPendingFrame(() => (
    <TurnGamesProvider
      rules={turns}
      presentations={[{ ...fixturePresentation, frame }]}
    >
      <Table />
    </TurnGamesProvider>
  ));
  return {
    board: () => boards.at(-1),
    end: (outcome: string) =>
      table.setCurrent(finishGameSession(game, outcome, 1000)),
    stepBackTo: (ply: number) => {
      reviews.at(-1)?.seek(ply);
      flush();
    },
  };
}

for (const outcome of ['black wins by resignation', 'draw', 'cancelled'])
  test(`a table tells its board how far the game went: ${outcome}`, () => {
    const table = tableWithBoard('');
    expect(table.board()?.position).toBe('fixture:0');
    expect(table.board()?.finalPosition).toBeUndefined();
    table.end(outcome);
    expect(table.board()?.position).toBe('fixture:0');
    expect(table.board()?.finalPosition).toBe('fixture:0');
  });

test('a finished table keeps the last position while the viewer steps back', async () => {
  const host = replayHost(turns);
  try {
    const table = tableWithBoard('ab');
    table.end('black wins by resignation');
    await host.drain();
    table.stepBackTo(1);
    await host.drain();
    expect(table.board()?.position).toBe('fixture:a');
    expect(table.board()?.finalPosition).toBe('fixture:ab');
  } finally {
    host.uninstall();
  }
});
