import type { Decision } from '@platform/policy-shared/decision';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import type { HintStage } from '@product/game-puzzle-shared/hint-stage';
import { hintStageFromRoom } from '@product/game-puzzle-shared/hint-stage';
import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';
import { puzzleNavFromState } from '@product/game-puzzle-shared/puzzle-nav';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePuzzleFeedPlayerEffects } from './use-puzzle-feed-player-effects';
import { usePuzzleFeedPlayerHandlers } from './use-puzzle-feed-player-handlers';
import { usePuzzleIdea } from './use-puzzle-idea';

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

export function usePuzzleFeedPlayerControls(args: ControlsArgs): {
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
  usePuzzleFeedPlayerEffects({
    puzzleId: args.puzzleId,
    solveIdx: args.furthestSolveIdx,
    status: args.status,
  });
  const { hintStage, nav, idea, showIdea } = useSolvingSteps(args);
  const handlers = usePuzzleFeedPlayerHandlers({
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
