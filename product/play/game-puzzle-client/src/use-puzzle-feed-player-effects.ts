import { createSteadyEffect } from '@platform/clock-client/steady';
import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';
import { PUZZLE_PLAY_STATUS } from '@product/game-puzzle-shared/play-attr';
import { PuzzleResultAttr } from '@product/game-puzzle-shared/play-result';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { type Accessor, untrack } from 'solid-js';
import { usePuzzleFeedback } from './use-puzzle-feedback';
import { usePuzzleStatusFeedback } from './use-puzzle-status-feedback';

export function usePuzzleFeedPlayerEffects(args: {
  puzzleId: Accessor<string>;
  solveIdx: Accessor<number>;
  status: Accessor<PuzzlePlayStatus | 'loading'>;
}): void {
  const feedback = usePuzzleFeedback();
  let seenSolveIdx: number | null = null;

  usePuzzleStatusFeedback({
    puzzleId: args.puzzleId,
    status: args.status,
    outcome: useSpaceRoomSelector(PuzzleResultAttr.outcome.from),
    feedback,
  });

  createSteadyEffect(
    () => ({
      puzzleId: args.puzzleId(),
      solveIdx: args.solveIdx(),
      status: args.status(),
    }),
    (now, before) => {
      if (before?.puzzleId !== now.puzzleId) seenSolveIdx = null;
      else if (before.solveIdx === now.solveIdx && before.status === now.status)
        return;
      const advanced =
        now.status === PUZZLE_PLAY_STATUS.solving &&
        seenSolveIdx !== null &&
        now.solveIdx > seenSolveIdx;
      seenSolveIdx = now.solveIdx;
      if (advanced) untrack(() => feedback.onCorrectMove());
    }
  );
}
