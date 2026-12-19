import {
  CHESS_MOVE_NOTATIONS,
  chessMoveNotationOf,
  chessMoveNumber,
  formatSanNotation,
} from '@libs/chess-puzzle-shared-ts/chess-puzzle-notation';
import { formatChessPuzzleThemeLabel } from '@libs/chess-puzzle-shared-ts/chess-puzzle-theme-label';
import { CHESS_PUZZLE_THEMES } from '@libs/chess-puzzle-shared-ts/chess-puzzle-themes';
import { puzzleCommentary } from '@libs/chess-puzzle-shared-ts/puzzle-commentary';
import { lichessPuzzleSource } from '@libs/chess-puzzle-shared-ts/puzzle-records';
import type { CatalogueLoadCopy } from '@libs/game-puzzle-client-ts/catalogue-load-client';
import type {
  GamePuzzlesClient,
  PuzzleAttempt,
} from '@libs/game-puzzle-client-ts/puzzle-client';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { requireTwoPlayerSide } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';

const chessCatalogueCopy: CatalogueLoadCopy = {
  title: () => <Trans>Load chess puzzles</Trans>,
  subtitle: () => (
    <Trans>
      Upload a missing Lichess file, then load its puzzles into this
      environment.
    </Trans>
  ),
  sourceName: lichessPuzzleSource.name,
  fileLabel: () => <Trans>Lichess puzzle database</Trans>,
  fileAccept: '.csv,.csv.zst,.zst,text/csv',
  fileHint: () => <Trans>Choose a .csv or .csv.zst file.</Trans>,
};

export const ChessStudy = deferredComponent(
  () => import('./chess-study'),
  'ChessStudy'
);
const ChessPuzzleBoard = deferredComponent(
  () => import('./chess-puzzle-board'),
  'ChessPuzzleBoard'
);
const ChessPuzzleAnnouncement = deferredComponent(
  () => import('./chess-puzzle-announcement'),
  'ChessPuzzleAnnouncement'
);

function ChessPuzzleCompanion(props: {
  readonly attempt: PuzzleAttempt;
}): JSX.Element {
  return (
    <ChessPuzzleAnnouncement
      status={props.attempt.status}
      moves={props.attempt.line}
      solveIdx={props.attempt.solveIdx}
      solverSide={() => requireTwoPlayerSide(props.attempt.solverSide())}
      hintStage={props.attempt.hintStage}
      fen={props.attempt.position}
      hintSquare={props.attempt.hintFrom}
    />
  );
}

export const chessPuzzlesClient: GamePuzzlesClient = {
  supportsMoveBrowsing: true,
  Study: ChessStudy,
  Board: ChessPuzzleBoard,
  companion: (attempt) =>
    puzzleCommentary({
      puzzleId: attempt.puzzleId(),
      fen: attempt.position(),
      status: attempt.status(),
      attemptFailed: attempt.completion()?.outcome === 'failed',
      solveIdx: attempt.solveIdx(),
      layoutKey: attempt.layoutKey(),
      wrongUci: attempt.wrongAction(),
      hint: attempt.hintStage(),
      opponentReplying: attempt.opponentReplying(),
      viewingHistory: attempt.viewingHistory(),
    }),
  Companion: ChessPuzzleCompanion,
  themes: { choices: CHESS_PUZZLE_THEMES, label: formatChessPuzzleThemeLabel },
  notation: {
    choices: CHESS_MOVE_NOTATIONS,
    format: (label, notation) =>
      formatSanNotation(label, chessMoveNotationOf(notation)),
    moveNumber: chessMoveNumber,
  },
  catalogue: chessCatalogueCopy,
};
