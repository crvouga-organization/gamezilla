import { Status } from '@platform/ui-semantic-client/semantic-status';
import { formatPuzzleRating } from '@product/game-puzzle-shared/rating';
import type { JSX } from '@solidjs/web';

type Rating = {
  rating: number | null;
  provisional?: boolean;
  current?: boolean;
  testId?: string;
  prefix?: string;
};

export function PuzzleRating(props: Rating): JSX.Element {
  const label = (): string | null => {
    const rating = props.rating;
    if (rating === null) return null;
    const value = formatPuzzleRating({
      rating,
      provisional: props.provisional === true,
    });
    return props.prefix === undefined ? value : `${props.prefix} ${value}`;
  };
  return (
    <Status
      subject="rating"
      label={label()}
      meaning={props.current ? 'current' : 'neutral'}
      dataSet={
        props.testId === undefined ? undefined : { testid: props.testId }
      }
    />
  );
}
