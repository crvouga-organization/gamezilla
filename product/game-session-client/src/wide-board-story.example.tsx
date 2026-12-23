import { WordPosition } from '@platform/game-board-ui-client/letters';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import type { JSX } from '@solidjs/web';
import type { SavedVariation } from './analysis-notebook';
import type { AnalysisSource } from './companion-analysis';

const LINES = ['A', 'B', 'C', 'D', 'E'];
const SQUARES = LINES.flatMap((row) => LINES.map((_, at) => `${row}${at + 1}`));
const START = 'grid:';

function placed(position: string): readonly string[] {
  return position.slice(START.length).split(',').filter(Boolean);
}

function WideBoard(
  props: Pick<
    GameBoardProps,
    'position' | 'interactive' | 'onAction' | 'testId'
  >
): JSX.Element {
  const cells = () =>
    SQUARES.map((square) => {
      const turn = placed(props.position).indexOf(square);
      const letter = turn < 0 ? '' : turn % 2 === 0 ? 'X' : 'O';
      return {
        id: square,
        letter,
        points: null,
        square: null,
        state: turn < 0 ? ('empty' as const) : ('committed' as const),
        label: `${square}: ${letter || 'empty'}`,
        enabled: props.interactive && turn < 0,
      };
    });
  return (
    <WordPosition
      task="edit"
      testId={props.testId}
      cells={cells()}
      change={(square) => props.onAction(square)}
    />
  );
}

function recorded(squares: readonly string[]): readonly RecordedMove[] {
  return squares.map((square, index) => ({
    action: square,
    label: square,
    before: START + squares.slice(0, index).join(','),
    after: START + squares.slice(0, index + 1).join(','),
  }));
}

export const WIDE_BOARD_GAME: AnalysisSource = {
  moves: recorded(['C3', 'C2', 'B2', 'D4', 'B4', 'B3', 'D2']),
  viewer: 'white',
  suggest: () => null,
  rules: {
    initial: () => START,
    legal: (position) =>
      SQUARES.filter((square) => !placed(position).includes(square)),
    play: (position, action) => {
      const squares = placed(position);
      if (!SQUARES.includes(action) || squares.includes(action)) return null;
      const next = [...squares, action];
      return {
        position: START + next.join(','),
        history: '',
        turn: next.length % 2 === 0 ? 'white' : 'black',
        label: action,
        winner: null,
        reason: null,
      };
    },
  },
  game: {
    Board: WideBoard,
    canFlip: false,
    endingDescription: () => undefined,
    sideLabel: (side) => (side === 'white' ? 'Crosses' : 'Noughts'),
  },
};

const LONG_GAME_MOVES = ['C3', 'C2', 'B2', 'D4', 'B4', 'B3', 'D2'].map(
  (square, index, squares): RecordedMove => ({
    action: square,
    label: square,
    before: START + (squares[index - 1] ?? ''),
    after: START + square,
  })
);

export const LONG_GAME: AnalysisSource = {
  moves: LONG_GAME_MOVES,
  viewer: 'white',
  suggest: () => null,
  rules: {
    initial: () => START,
    legal: (position) =>
      SQUARES.filter((square) => !placed(position).includes(square)),
    play: (position, action, _history, line) => {
      if (!SQUARES.includes(action) || placed(position).includes(action))
        return null;
      return {
        position: START + action,
        history: '',
        turn: line.length % 2 === 0 ? 'black' : 'white',
        label: action,
        winner: null,
        reason: null,
      };
    },
  },
  game: { ...WIDE_BOARD_GAME.game, id: 'long-game' },
};

export const LONGEST_LINE: SavedVariation = {
  index: 2,
  before: `${START}C2`,
  actions: Array.from({ length: 128 }, (_, at) => (at % 2 === 0 ? 'E1' : 'E2')),
};

export function WideBoardAfter(props: {
  readonly ply: number;
  readonly game: AnalysisSource;
}): JSX.Element {
  return (
    <WideBoard
      position={
        props.ply === 0
          ? START
          : (props.game.moves[props.ply - 1]?.after ?? START)
      }
      interactive={false}
      onAction={() => undefined}
      testId="game-history-board"
    />
  );
}
