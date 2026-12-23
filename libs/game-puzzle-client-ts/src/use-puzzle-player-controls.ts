import type { HintStage } from '@libs/game-puzzle-shared-ts/hint-stage';
import { hintStageFromRoom } from '@libs/game-puzzle-shared-ts/hint-stage';
import type { PuzzlePlayStatus } from '@libs/game-puzzle-shared-ts/play-attr';
import { puzzleNavFromState } from '@libs/game-puzzle-shared-ts/puzzle-nav';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { puzzleLineLayout } from '@pkgs/turn-game-shared-ts/game-puzzles';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import { usePuzzleIdea } from './use-puzzle-idea';
import { usePuzzlePlayerEffects } from './use-puzzle-player-effects';
import { usePuzzlePlayerHandlers } from './use-puzzle-player-handlers';

type ControlsArgs = {
  puzzleId: Accessor<string>;
  moves: Accessor<string>;
  solveIdx: Accessor<number>;
  furthestSolveIdx: Accessor<number>;
  position: Accessor<string | null>;
  startedAtMs: Accessor<number | null>;
  status: Accessor<PuzzlePlayStatus | 'loading'>;
  hintFrom: Accessor<string | null>;
  solutionRevealed: Accessor<boolean>;
  onMoveRaw: (action: string) => void;
  setLastAction: (action: string) => void;
  appendUsedHint: () => Promise<void>;
  onRequestNext: () => void;
};

function useSolvingSteps(args: ControlsArgs) {
  const { start: firstSolveIdx } = puzzleLineLayout(
    usePuzzleGame().game.puzzles
  );
  const hintStage = createMemo(() =>
    hintStageFromRoom({
      status: args.status(),
      expectedFromSquare: args.hintFrom(),
      solutionRevealed: args.solutionRevealed(),
    })
  );
  const nav = createMemo(() =>
    puzzleNavFromState({
      status: args.status(),
      solveIdx: args.solveIdx(),
      furthestSolveIdx: args.furthestSolveIdx(),
      moves: args.moves(),
      firstSolveIdx,
    })
  );
  const { idea, showIdea } = usePuzzleIdea({
    puzzleId: args.puzzleId,
    startedAtMs: args.startedAtMs,
    solveIdx: args.solveIdx,
    moves: args.moves,
    position: args.position,
    open: () =>
      args.status() === 'solving' && hintStage() === 'none' && nav().atFrontier,
  });
  return { hintStage, nav, idea, showIdea };
}

export function usePuzzlePlayerControls(args: ControlsArgs): {
  hintStage: Accessor<HintStage>;
  idea: Accessor<string | null>;
  atFrontier: Accessor<boolean>;
  canGoForward: Accessor<boolean>;
  onMove: (action: string) => void;
  onHint: () => void;
  onSolution: () => void;
  onRetry: () => void;
  onSkip: () => void;
  onNext: () => void;
  hintDenial: Accessor<Decision | null>;
  dismissHintDenial: () => void;
} {
  usePuzzlePlayerEffects({
    puzzleId: args.puzzleId,
    solveIdx: args.furthestSolveIdx,
    status: args.status,
  });
  const { hintStage, nav, idea, showIdea } = useSolvingSteps(args);
  const handlers = usePuzzlePlayerHandlers({
    puzzleId: args.puzzleId,
    status: args.status,
    hintStage,
    showIdea,
    onMoveRaw: args.onMoveRaw,
    setLastAction: args.setLastAction,
    appendUsedHint: args.appendUsedHint,
    onRequestNext: args.onRequestNext,
  });
  return {
    hintStage,
    idea,
    atFrontier: () => nav().atFrontier,
    canGoForward: () => nav().canGoForward,
    onMove: handlers.onMove,
    onHint: handlers.onHint,
    onSolution: handlers.onSolution,
    onRetry: handlers.onRetry,
    onSkip: handlers.onSkip,
    onNext: handlers.onNext,
    hintDenial: handlers.hintDenial,
    dismissHintDenial: handlers.dismissHintDenial,
  };
}
