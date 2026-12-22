import { WordPosition } from '@pkgs/game-board-ui-client-ts/letters';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { RecordedMove } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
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

export function WideBoardAfter(props: { readonly ply: number }): JSX.Element {
  return (
    <WideBoard
      position={
        props.ply === 0
          ? START
          : (WIDE_BOARD_GAME.moves[props.ply - 1]?.after ?? START)
      }
      interactive={false}
      onAction={() => undefined}
      testId="game-history-board"
    />
  );
}
