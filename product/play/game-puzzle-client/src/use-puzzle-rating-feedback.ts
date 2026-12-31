import { createSteadyEffect } from '@platform/clock-client/steady';
import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import { type Accessor, createMemo, untrack } from 'solid-js';

export function usePuzzleRatingFeedback(args: {
  readonly completion: Accessor<PuzzleCompletion>;
  readonly feedbackEnabled: Accessor<boolean>;
  readonly onDisplayRatingChange: (rating: number) => void;
  readonly onRatingComplete: (delta: number) => void;
}): { readonly displayRating: Accessor<number> } {
  const displayRating = createMemo(() => args.completion().ratingAfter);
  const completionKey = createMemo(() => {
    const completion = args.completion();
    return `${completion.outcome}-${completion.ratingBefore}-${completion.ratingAfter}-${completion.rated}`;
  });
  createSteadyEffect(completionKey, () =>
    untrack(() => {
      const completion = args.completion();
      args.onDisplayRatingChange(completion.ratingAfter);
      if (args.feedbackEnabled()) args.onRatingComplete(completion.delta);
    })
  );
  return { displayRating };
}
