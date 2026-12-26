import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { PuzzleHistoryPly } from '@product/game-puzzle-shared/move-history';
import { buildPuzzleMoveHistory } from '@product/game-puzzle-shared/move-history';
import type { PuzzleNavIntent } from '@product/game-puzzle-shared/puzzle-nav';
import {
  puzzleProgression,
  resolvePuzzleNavTarget,
} from '@product/game-puzzle-shared/puzzle-nav';
import {
  positionAt,
  setupPuzzle,
} from '@product/game-puzzle-shared/puzzle-setup';
import { lineActions, lineLength } from '@product/game-puzzle-shared/step';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';

export type PuzzleReviewBoardModel = {
  readonly ready: Accessor<boolean>;
  readonly displayPosition: Accessor<string>;
  readonly orientation: Accessor<GameSide>;
  readonly plies: Accessor<readonly PuzzleHistoryPly[]>;
  readonly solveIdx: Accessor<number>;
  readonly lastSolveIdx: Accessor<number>;
  readonly canGoBack: Accessor<boolean>;
  readonly canGoForward: Accessor<boolean>;
  readonly progression: Accessor<'step' | 'jump'>;
  readonly onSeek: (solveIdx: number) => void;
  readonly onNavigate: (intent: PuzzleNavIntent) => void;
};

export type PuzzleReviewCursor = {
  readonly solveIdx: Accessor<number | null>;
  readonly seek: (index: number) => void;
  readonly hideFutureMoves?: boolean;
};

type ReviewGame = ReturnType<typeof usePuzzleGame>['game'];

function useReviewPosition(args: {
  readonly game: ReviewGame;
  readonly initialPosition: string;
  readonly moves: string;
  readonly cursor: PuzzleReviewCursor;
  readonly firstSolveIdx: number;
}) {
  const { game, initialPosition, moves, cursor, firstSolveIdx } = args;
  const setup = createMemo(() =>
    setupPuzzle(game, initialPosition, lineActions(moves))
  );
  const tokensLength = createMemo(() => lineLength(moves));
  const solveIdx = createMemo(() => {
    const selected = cursor.solveIdx();
    return selected !== null &&
      selected >= firstSolveIdx &&
      selected <= tokensLength()
      ? selected
      : tokensLength();
  });
  const plies = createMemo(() =>
    buildPuzzleMoveHistory(game, {
      position: initialPosition,
      moves,
      throughIdx: cursor.hideFutureMoves ? solveIdx() : tokensLength(),
    })
  );
  const displayPosition = createMemo(() => {
    const atIdx = positionAt(
      game,
      initialPosition,
      lineActions(moves),
      solveIdx()
    );
    if (atIdx !== null) return atIdx;
    const s = setup();
    return s.kind === 'ready' ? s.displayPosition : '';
  });
  const orientation = createMemo<GameSide>(() => {
    const s = setup();
    return s.kind === 'ready' ? s.solverSide : 'white';
  });
  const ready = createMemo(
    () => setup().kind === 'ready' && displayPosition().length > 0
  );
  return {
    tokensLength,
    solveIdx,
    plies,
    displayPosition,
    orientation,
    ready,
  };
}

export function usePuzzleReviewBoard(
  initialPosition: string,
  moves: string,
  cursor: PuzzleReviewCursor
): PuzzleReviewBoardModel {
  const { game } = usePuzzleGame();
  const firstSolveIdx = puzzleLineLayout(game.puzzles).start;
  const [progression, setProgression] = createSignal<'step' | 'jump'>('jump');
  const position = useReviewPosition({
    game,
    initialPosition,
    moves,
    cursor,
    firstSolveIdx,
  });
  const { tokensLength, solveIdx } = position;

  const canGoBack = createMemo(() => solveIdx() > firstSolveIdx);
  const canGoForward = createMemo(() => solveIdx() < tokensLength());

  const seek = (targetSolveIdx: number, progress: 'step' | 'jump'): void => {
    if (targetSolveIdx < firstSolveIdx) return;
    if (targetSolveIdx > tokensLength()) return;
    const current = solveIdx();
    if (targetSolveIdx === current) return;
    setProgression(progress);
    cursor.seek(targetSolveIdx);
  };

  const onSeek = (targetSolveIdx: number): void => seek(targetSolveIdx, 'jump');

  const onNavigate = (intent: PuzzleNavIntent): void => {
    const target = resolvePuzzleNavTarget({
      intent,
      solveIdx: solveIdx(),
      furthestSolveIdx: tokensLength(),
      firstSolveIdx,
    });
    if (target === null) return;
    seek(target, puzzleProgression(intent, solveIdx(), target));
  };

  return {
    ready: position.ready,
    displayPosition: position.displayPosition,
    orientation: position.orientation,
    plies: position.plies,
    solveIdx,
    lastSolveIdx: tokensLength,
    canGoBack,
    canGoForward,
    progression,
    onSeek,
    onNavigate,
  };
}
