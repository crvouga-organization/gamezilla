import { chessPuzzleLastMove } from '@libs/chess-puzzle-shared-ts/last-move';
import type { PuzzleBoardProps } from '@libs/game-puzzle-client-ts/puzzle-client';
import { ChessPosition } from '@pkgs/chess-board-root-client-ts/position';
import { formatUci } from '@pkgs/chess-rules-shared-ts/uci';
import { requireTwoPlayerSide } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';

function PlayBoard(input: { board: PuzzleBoardProps }): JSX.Element {
  const look = useChessBoardLook();
  return (
    <ChessPosition
      activity="solve"
      preferences={look}
      progression={input.board.progression}
      replyWindowMs={input.board.replyWindowMs}
      testId={input.board.testId}
      onBrowse={input.board.onBrowse}
      fen={input.board.position}
      fenSyncKey={input.board.syncKey}
      orientation={requireTwoPlayerSide(input.board.orientation)}
      interactive={input.board.interactive}
      onMove={(move) => input.board.onAction(formatUci(move))}
      lastMove={chessPuzzleLastMove(input.board.lastAction)}
      marks={input.board.marks}
      suggestions={input.board.suggestions}
    />
  );
}

function ReviewBoard(input: { board: PuzzleBoardProps }): JSX.Element {
  const look = useChessBoardLook();
  return (
    <ChessPosition
      activity="review"
      preferences={look}
      progression={input.board.progression}
      testId={input.board.testId}
      onBrowse={input.board.onBrowse}
      fen={input.board.position}
      fenSyncKey={input.board.syncKey}
      orientation={requireTwoPlayerSide(input.board.orientation)}
      lastMove={chessPuzzleLastMove(input.board.lastAction)}
    />
  );
}

/**
 * Chess's board for the platform's puzzle screens, its coordinates inside
 * the squares, filling the
 * well the screen measured: in `play` the solver's
 * moves (reported in UCI, never auto-queened), a hint's square outline, a wrong
 * move's cross and the solution and suggestions as arrows; in `review` a
 * read-only position stepping through the line.
 */
export function ChessPuzzleBoard(props: PuzzleBoardProps): JSX.Element {
  return (
    <Show when={props.mode === 'play'} fallback={<ReviewBoard board={props} />}>
      <PlayBoard board={props} />
    </Show>
  );
}
