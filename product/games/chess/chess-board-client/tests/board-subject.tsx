import type { BoardMotionEnvironment } from '@pkgs/chess-board-root-shared-ts/board-motion';
import type { ChessBoardProps } from '@pkgs/chess-board-root-shared-ts/chess-board-types';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import { BoardMotionProvider } from '../src/board-motion-context';
import { ChessBoard } from '../src/chess-board';
import styles from '../src/chess-board/chess-board.module.css';

export {
  BoardMotionProvider,
  createWallMotionEnvironment,
} from '../src/board-motion-context';
export { ChessSample } from '../src/chess-board';
export {
  chessBoardLookProps,
  chessSlide,
  FAST_SLIDE_MS,
} from '../src/chess-board/position-policy';
export { ChessBoardFrame } from '../src/chess-board-frame';
export { createBoardKeyHandler } from '../src/chess-board-keys';

export function hasHeldPiece(board: Element) {
  return [...board.querySelectorAll('[data-piece-square]')].some((piece) =>
    piece.classList.contains(styles['lifted'] ?? '')
  );
}

type Scenario = { motion: BoardMotionEnvironment } & (
  | { kind: 'benchmark'; sample: () => JSX.Element }
  | { kind: 'browser'; config: () => ChessBoardProps }
  | {
      kind: 'simulation';
      config: () => ChessBoardProps;
      onMove: NonNullable<ChessBoardProps['onMove']>;
      onUserArrowsChange: NonNullable<ChessBoardProps['onUserArrowsChange']>;
    }
);

function subject(read: () => Scenario) {
  const props = read();
  switch (props.kind) {
    case 'benchmark':
      return props.sample();
    case 'browser':
      return (
        <ChessBoard {...props.config()} dataSet={{ testid: 'browser-board' }} />
      );
    case 'simulation':
      return (
        <ChessBoard
          {...props.config()}
          dataSet={{ testid: 'example-board' }}
          onMove={props.onMove}
          onUserArrowsChange={props.onUserArrowsChange}
        />
      );
  }
}

export function BoardScenario(props: Scenario) {
  return (
    <ThemeProvider>
      <BoardMotionProvider value={untrack(() => props.motion)}>
        {subject(() => props)}
      </BoardMotionProvider>
    </ThemeProvider>
  );
}
