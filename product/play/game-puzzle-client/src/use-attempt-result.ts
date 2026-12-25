import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import type { PuzzleMoveTarget } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { type Accessor, createMemo } from 'solid-js';
import { attemptScorecard } from './content-attempt-scorecard';
import { savedCompletion } from './content-attempt-standing';
import { useAttemptDaily } from './use-attempt-daily';

export function useAttemptResult(
  attempt: Accessor<ContentAttempt>,
  standing: {
    readonly writer: { readonly pending: Accessor<boolean> };
    readonly moveTarget: Accessor<PuzzleMoveTarget | null>;
  }
) {
  const data = useContentLibraryState();
  const completion = createMemo(() => savedCompletion(data, attempt()));
  const daily = useAttemptDaily(attempt);
  const scorecard = createMemo(() =>
    attemptScorecard({
      attempt: attempt(),
      completion: standing.writer.pending() ? undefined : completion(),
      target: standing.moveTarget(),
    })
  );
  return { solvedBefore: () => completion() !== undefined, scorecard, daily };
}
