import type { PuzzleMoveTarget } from '@platform/turn-game-shared/game-puzzle-packs';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { type Accessor, createMemo } from 'solid-js';
import { attemptScorecard } from './puzzle-pack-attempt-scorecard';
import { savedCompletion } from './puzzle-pack-attempt-standing';
import { useAttemptDaily } from './use-attempt-daily';

export function useAttemptResult(
  attempt: Accessor<ContentAttempt>,
  standing: {
    readonly writer: { readonly pending: Accessor<boolean> };
    readonly moveTarget: Accessor<PuzzleMoveTarget | null>;
  }
) {
  const data = usePuzzlePacksLibraryState();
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
