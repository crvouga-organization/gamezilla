import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { requireTwoPlayerSide } from '@platform/turn-game-shared/game-rules';
import {
  CHESS_MOVE_NOTATIONS,
  chessMoveNotationOf,
  chessMoveNumber,
  formatSanNotation,
} from '@product/chess-puzzle-shared/chess-puzzle-notation';
import { formatChessPuzzleThemeLabel } from '@product/chess-puzzle-shared/chess-puzzle-theme-label';
import {
  CHESS_PUZZLE_THEMES,
  type ChessPuzzleTheme,
} from '@product/chess-puzzle-shared/chess-puzzle-themes';
import { puzzleCommentary } from '@product/chess-puzzle-shared/puzzle-commentary';
import { lichessPuzzleSource } from '@product/chess-puzzle-shared/puzzle-records';
import {
  puzzleIdea,
  type SolutionMove,
  tellBetterMove,
} from '@product/chess-study-client/chess-puzzle-lines';
import type { CatalogueLoadCopy } from '@product/game-puzzle-client/catalogue-load-client';
import type {
  PuzzleAttempt,
  PuzzleFeedClient,
} from '@product/game-puzzle-client/puzzle-feed-client';
import type { JSX } from '@solidjs/web';

const practiceThemes: readonly ChessPuzzleTheme[] = [
  ...CHESS_PUZZLE_THEMES.filter(
    (theme) => theme.endsWith('Mate') || theme.endsWith('Endgame')
  ),
  'fork',
  'pin',
  'skewer',
  'doubleCheck',
  'discoveredCheck',
  'discoveredAttack',
  'xRayAttack',
  'attraction',
  'deflection',
  'capturingDefender',
  'clearance',
  'collinearMove',
  'interference',
  'intermezzo',
  'zugzwang',
  'trappedPiece',
  'hangingPiece',
  'underPromotion',
  'promotion',
  'enPassant',
  'castling',
  'attackingF2F7',
  'advancedPawn',
  'quietMove',
  'sacrifice',
  'defensiveMove',
  'exposedKing',
  'kingsideAttack',
  'queensideAttack',
  'mateIn1',
  'mateIn2',
  'mateIn3',
  'mateIn4',
  'mateIn5',
];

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
export const importedHistory = {
  label: () => t`Lichess games`,
  Screen: deferredComponent(
    () => import('./lichess-history'),
    'LichessHistory'
  ),
};

const ChessPuzzleBoard = deferredComponent(
  () => import('./chess-puzzle-board'),
  'ChessPuzzleBoard'
);
const ChessPuzzleAnnouncement = deferredComponent(
  () => import('./chess-puzzle-announcement'),
  'ChessPuzzleAnnouncement'
);

export function preloadChessPuzzleBoard() {
  return Promise.all([
    ChessPuzzleBoard.preload(),
    ChessPuzzleAnnouncement.preload(),
  ]);
}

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

function solutionMove(attempt: PuzzleAttempt): SolutionMove | null {
  const position = attempt.position();
  const [action, ...rest] = attempt.remaining();
  return position === null || action === undefined
    ? null
    : { position, action, continues: rest.length > 0 };
}

const openingFamilies = [
  'Caro-Kann_Defense',
  'English_Opening',
  'Four_Knights_Game',
  'French_Defense',
  'Indian_Defense',
  'Italian_Game',
  'Kings_Gambit_Accepted',
  'Queens_Pawn_Game',
  'Ruy_Lopez',
  'Scandinavian_Defense',
  'Scotch_Game',
  'Sicilian_Defense',
  'Slav_Defense',
];

export const chessFeedThemes = {
  choices: [
    ...CHESS_PUZZLE_THEMES,
    ...openingFamilies.map((name) => 'tag:' + name),
  ],
  label: (key: string) => {
    if (!key.startsWith('tag:')) return formatChessPuzzleThemeLabel(key);
    const name = key
      .slice(4)
      .replaceAll('_', ' ')
      .replace(/^Kings /, 'King’s ')
      .replace(/^Queens /, 'Queen’s ');
    return t`Opening · ${name}`;
  },
};

export const chessPuzzleFeedClient: PuzzleFeedClient = {
  supportsMoveBrowsing: true,
  Study: ChessStudy,
  Board: ChessPuzzleBoard,
  idea: puzzleIdea,
  companion: (attempt) => {
    const line = puzzleCommentary({
      puzzleId: attempt.puzzleId(),
      fen: attempt.position(),
      status: attempt.status(),
      attemptFailed: attempt.completion()?.outcome === 'failed',
      helped: attempt.helped(),
      solveIdx: attempt.solveIdx(),
      layoutKey: attempt.layoutKey(),
      wrongUci: attempt.wrongAction(),
      hint: attempt.hintStage(),
      opponentReplying: attempt.opponentReplying(),
      viewingHistory: attempt.viewingHistory(),
    });
    const solution = solutionMove(attempt);
    return line === null || solution === null
      ? line
      : tellBetterMove(line, solution);
  },
  Companion: ChessPuzzleCompanion,
  themes: { ...chessFeedThemes, practice: practiceThemes },
  notation: {
    choices: CHESS_MOVE_NOTATIONS,
    format: (label, notation) =>
      formatSanNotation(label, chessMoveNotationOf(notation)),
    moveNumber: chessMoveNumber,
  },
  catalogue: chessCatalogueCopy,
};

export const ChessReviewExplorer = deferredComponent(
  () => import('@product/chess-study-client/opening-explorer'),
  'ReviewExplorer'
);
