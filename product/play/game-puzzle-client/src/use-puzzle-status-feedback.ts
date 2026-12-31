import { createSteadyEffect } from '@platform/clock-client/steady';
import type { PuzzleOutcomeKind } from '@product/game-puzzle-shared/interaction-entities';
import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';

import { PUZZLE_PLAY_STATUS } from '@product/game-puzzle-shared/play-attr';
import { type Accessor, untrack } from 'solid-js';

type PuzzleFeedback = {
  onCorrectMove?: () => void;
  onWrongMove: () => void;
  onSolved: () => void;
};

export function usePuzzleStatusFeedback(args: {
  puzzleId: Accessor<string>;
  status: Accessor<PuzzlePlayStatus | 'loading'>;
  outcome?: Accessor<PuzzleOutcomeKind | null>;
  feedback: PuzzleFeedback;
}): void {
  let retried = false;

  createSteadyEffect(
    () => ({ puzzleId: args.puzzleId(), status: args.status() }),
    (now, before) => {
      if (before?.puzzleId !== now.puzzleId) {
        retried = false;
        return;
      }
      if (before.status === now.status) return;
      if (now.status === PUZZLE_PLAY_STATUS.solving)
        retried = before.status === PUZZLE_PLAY_STATUS.wrong;
      if (before.status !== PUZZLE_PLAY_STATUS.solving) return;
      if (now.status === PUZZLE_PLAY_STATUS.wrong)
        untrack(() => args.feedback.onWrongMove());
      if (now.status === PUZZLE_PLAY_STATUS.solved) {
        untrack(() => {
          if (retried || args.outcome?.() === 'failed')
            args.feedback.onCorrectMove?.();
          else args.feedback.onSolved();
        });
      }
    }
  );
}
