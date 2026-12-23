import { formatPuzzleRating } from '@product/game-puzzle-shared/rating';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/** How far an attempt moved the rating, or that it stood still. */
export function RatingDelta(props: { readonly delta: number }): JSX.Element {
  return (
    <Show when={props.delta !== 0} fallback={<Trans>Same rating</Trans>}>
      {props.delta > 0 ? `+${props.delta}` : String(props.delta)}
    </Show>
  );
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
    <Section purpose="rating">
      <Section purpose="stat">
        <Narrative purpose="metadata">
          <Trans>Your rating</Trans>
        </Narrative>
      </Section>
      <Section purpose="stat">
        <Heading purpose="standing" testId="chess-puzzle-summary-rating">
          {formatPuzzleRating({
            rating: props.displayRating,
            provisional: props.provisional,
          })}
        </Heading>
      </Section>
      <Section purpose="delta" rated={props.rated}>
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
            <RatingDelta delta={props.delta} />
          ) : (
            <Trans>Unrated · already played</Trans>
          )}
        </Narrative>
      </Section>
    </Section>
  );
}
