import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { CompanionAnalysis } from './companion-analysis-view';
import type { CompanionReview } from './companion-review-view';

function BetterMoveButton(props: {
  readonly review: CompanionReview;
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
}): JSX.Element {
  const pointed = () => props.review.pointed?.ply === props.ply;
  const verdict = () => props.review.verdicts[props.ply - 1];
  return (
    <Action
      purpose="alternative"
      label={
        <Show when={pointed()} fallback={<Trans>Better move</Trans>}>
          <Trans>Move played</Trans>
        </Show>
      }
      task="hint"
      disabled={!pointed() && !verdict()?.better}
      run={() => {
        const shown = verdict();
        if (pointed()) props.onSeek(props.ply + 1);
        else if (shown !== undefined) props.review.onPoint(shown);
      }}
      dataSet={{ testid: 'companion-review-best' }}
    />
  );
}

/** Beside a replay's steps: the better move for the one on the board. */
export function CompanionReviewCommands(props: {
  readonly review: CompanionReview | null | undefined;
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
}): JSX.Element {
  return (
    <Show when={!props.review?.retry && props.review}>
      {(review) => (
        <>
          <BetterMoveButton
            review={review()}
            ply={props.ply}
            onSeek={props.onSeek}
          />
          <Show when={review().analysis} keyed>
            {(source) => (
              <CompanionAnalysis
                review={review()}
                source={source}
                ply={props.ply}
              />
            )}
          </Show>
        </>
      )}
    </Show>
  );
}
