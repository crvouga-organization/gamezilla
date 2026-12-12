import { formatPuzzleRating } from '@libs/game-puzzle-shared-ts/rating';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';

import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

export type PuzzleRatingDeltaProps = {
  ratingBefore: number;
  ratingAfter: number;
  delta: number;
  displayRating: number;
  /** False for a repeat attempt / exhausted-pool re-serve (§8, §9). */
  rated: boolean;
  /** §8 provisional marker on the headline rating. */
  provisional: boolean;
  /** The attempt's outcome is failed, however its line ended. */
  failed: boolean;
};

export function PuzzleRatingDelta(props: PuzzleRatingDeltaProps): JSX.Element {
  return (
    <StackHorizontal align="baseline" gap="sm" shrink>
      <StackHorizontal>
        <Narrative purpose="metadata">
          <Trans>Your rating</Trans>
        </Narrative>
      </StackHorizontal>
      <StackHorizontal>
        <Heading purpose="standing" testId="chess-puzzle-summary-rating">
          {formatPuzzleRating({
            rating: props.displayRating,
            provisional: props.provisional,
          })}
        </Heading>
      </StackHorizontal>
      <StackHorizontal shrink={!props.rated}>
        <Narrative
          purpose="result"
          movement={{
            delta: props.delta,
            counted: props.rated,
            failed: props.failed,
          }}
          testId="chess-puzzle-summary-delta"
        >
          {props.rated ? (
            formatSignedDelta(props.delta)
          ) : (
            <Trans>Unrated · already played</Trans>
          )}
        </Narrative>
      </StackHorizontal>
    </StackHorizontal>
  );
}
