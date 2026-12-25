import { formatPuzzleRating } from '@libs/game-puzzle-shared-ts/rating';
import type { PuzzleStats } from '@libs/game-puzzle-shared-ts/stats';
import { RatingHistory } from '@pkgs/game-companion-client-ts/review';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';

import type { JSX } from '@solidjs/web';

export type PuzzleRatingCardProps = {
  readonly stats: PuzzleStats;
  /** The summary names the figure for tests; the trend repeats it. */
  readonly ratingTestId?: string | undefined;
  readonly chartTestId?: string | undefined;
};

/**
 * The puzzle rating on one card: the number, how far it has moved over the
 * drawn series, and the series as a chart with its lowest and highest said
 * in numbers. With nothing rated yet it is the number alone. A provisional
 * rating says so in words, so its question mark is never the only cue.
 */
export function PuzzleRatingCard(props: PuzzleRatingCardProps): JSX.Element {
  return (
    <RatingHistory
      values={props.stats.ratingSeries}
      rating={formatPuzzleRating({
        rating: props.stats.currentRating,
        provisional: props.stats.provisional,
      })}
      label={
        props.stats.provisional ? (
          <Trans>Provisional puzzle rating</Trans>
        ) : undefined
      }
      ratingTestId={props.ratingTestId}
      chartTestId={props.chartTestId}
    />
  );
}
