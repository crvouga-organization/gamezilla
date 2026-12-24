import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { PuzzleRatingDelta } from './puzzle-rating-delta';

function SummaryMeta(props: { completion: PuzzleCompletion }): JSX.Element {
  return (
    <Show when={props.completion.streak > 1}>
      <Section purpose="indication">
        <Status
          meaning="reward"
          signal="streak"
          label={<Trans>{props.completion.streak} streak</Trans>}
        />
      </Section>
    </Show>
  );
}

export type PuzzleSummaryCardProps = {
  completion: PuzzleCompletion;
  displayRating: number;
  provisional: boolean;
};

/** The rating a finished puzzle made, and the streak it kept. */
export function PuzzleSummaryCard(props: PuzzleSummaryCardProps): JSX.Element {
  return (
    <Section purpose="outcome">
      <PuzzleRatingDelta
        ratingBefore={props.completion.ratingBefore}
        ratingAfter={props.completion.ratingAfter}
        delta={props.completion.delta}
        displayRating={props.displayRating}
        rated={props.completion.rated}
        provisional={props.provisional}
        failed={props.completion.outcome === 'failed'}
      />
      <SummaryMeta completion={props.completion} />
    </Section>
  );
}
