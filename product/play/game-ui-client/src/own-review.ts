import { createContext, createEffect, untrack, useContext } from 'solid-js';

/**
 * Looking back through the moves on a device that only watches. The space
 * locks its stage there, so its own bar shows the way in, and the review
 * claims the stage while it is open: it reaches nobody else.
 */
export const OwnReview = createContext<{
  readonly offer: (open: () => void) => () => void;
  readonly begin: () => () => void;
} | null>(null);

export function useReviewOffer(
  offered: () => boolean,
  open: () => () => void
): void {
  const review = useContext(OwnReview);
  if (review)
    createEffect(offered, (shown) =>
      shown ? review.offer(() => untrack(open)()) : undefined
    );
}

export function useOwnReview(): void {
  const review = useContext(OwnReview);
  if (review)
    createEffect(
      () => review,
      (current) => current.begin()
    );
}
