import { formatPuzzleRating } from '@libs/game-puzzle-shared-ts/rating';
import {
  Status,
  type StatusMeaning,
} from '@pkgs/ui-root-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';

const HIDDEN_RATING = ' '.repeat(4);

export type PuzzleRatingBadgeProps = {
  rating: number;
  /** §8: append the "?" marker while the rating is still provisional. */
  provisional?: boolean;
  /** Default `neutral`: a quiet fact among the feed's other tags. */
  intent?: StatusMeaning;
  testId?: string;
  /** Hide the badge without dropping its box, so a later rating cannot reflow the row. */
  invisible?: boolean;
  /** Names the number before it ("Puzzle rating 1702"). */
  prefix?: string | undefined;
};

/** A puzzle rating as a badge, provisional marker included. */
export function PuzzleRatingBadge(props: PuzzleRatingBadgeProps): JSX.Element {
  const value = (): string =>
    props.invisible === true
      ? HIDDEN_RATING
      : formatPuzzleRating({
          rating: props.rating,
          provisional: props.provisional === true,
        });
  const label = (): string =>
    props.prefix === undefined || props.invisible === true
      ? value()
      : `${props.prefix} ${value()}`;
  return (
    <Status
      label={label()}
      meaning={props.intent ?? 'neutral'}
      awaitingValue={props.invisible === true}
      dataSet={
        props.testId === undefined ? undefined : { testid: props.testId }
      }
    />
  );
}
