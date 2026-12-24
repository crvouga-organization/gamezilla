import type { PuzzlePlayStatus } from './play-attr';
import { PUZZLE_PLAY_STATUS } from './play-attr';
import { lineLength, nextForwardSolveIdx, prevSolveIdx } from './step';

export type PuzzleNavModel = {
  atFrontier: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
};

export function puzzleNavFromState(args: {
  status: PuzzlePlayStatus | 'loading';
  solveIdx: number;
  furthestSolveIdx: number;
  moves: string;
  firstSolveIdx: 0 | 1;
}): PuzzleNavModel {
  const { status, solveIdx, furthestSolveIdx, moves } = args;
  const scrubbing =
    status === PUZZLE_PLAY_STATUS.solving ||
    status === PUZZLE_PLAY_STATUS.solved ||
    status === PUZZLE_PLAY_STATUS.revealed;
  if (!scrubbing) {
    return { atFrontier: true, canGoBack: false, canGoForward: false };
  }
  const tokensLength = lineLength(moves);
  const canGoBack = prevSolveIdx(solveIdx, args.firstSolveIdx) !== null;
  const canGoForward =
    nextForwardSolveIdx({
      solveIdx,
      furthestSolveIdx,
      tokensLength,
    }) !== null;
  return {
    atFrontier: solveIdx >= furthestSolveIdx,
    canGoBack,
    canGoForward,
  };
}

export const PUZZLE_NAV_INTENT = {
  start: 'start',
  back: 'back',
  forward: 'forward',
  end: 'end',
} as const;

export type PuzzleNavIntent =
  (typeof PUZZLE_NAV_INTENT)[keyof typeof PUZZLE_NAV_INTENT];

export function resolvePuzzleNavTarget(args: {
  intent: PuzzleNavIntent;
  solveIdx: number;
  furthestSolveIdx: number;
  firstSolveIdx: 0 | 1;
}): number | null {
  const { intent, solveIdx, furthestSolveIdx, firstSolveIdx } = args;
  if (furthestSolveIdx < firstSolveIdx) return null;
  const target = navTarget(intent, solveIdx, furthestSolveIdx, firstSolveIdx);
  const clamped = Math.min(Math.max(target, firstSolveIdx), furthestSolveIdx);
  return clamped === solveIdx ? null : clamped;
}

function navTarget(
  intent: PuzzleNavIntent,
  solveIdx: number,
  furthestSolveIdx: number,
  firstSolveIdx: 0 | 1
): number {
  switch (intent) {
    case PUZZLE_NAV_INTENT.start:
      return firstSolveIdx;
    case PUZZLE_NAV_INTENT.end:
      return furthestSolveIdx;
    case PUZZLE_NAV_INTENT.back:
      return solveIdx - 1;
    case PUZZLE_NAV_INTENT.forward:
      return solveIdx + 1;
  }
}

export function puzzleProgression(
  intent: PuzzleNavIntent,
  fromSolveIdx: number,
  toSolveIdx: number
): 'step' | 'jump' {
  if (intent === 'start' || intent === 'end') return 'jump';
  return Math.abs(toSolveIdx - fromSolveIdx) === 1 ? 'step' : 'jump';
}
