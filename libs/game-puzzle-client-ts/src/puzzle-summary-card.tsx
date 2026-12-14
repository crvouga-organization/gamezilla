import type { PuzzleCompletion } from '@libs/game-puzzle-shared-ts/completion';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';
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
