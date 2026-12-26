import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PuzzleChallengeResult } from './puzzle-challenge';

export function PuzzleSurvivalRules(): JSX.Element {
  return (
    <Narrative purpose="guidance">
      <Trans>
        Play puzzles you’ve seen before, with no time limit. Finish every move
        in a puzzle to add one to your streak. The first wrong move ends your
        streak. Your rating stays the same.
      </Trans>
    </Narrative>
  );
}

export function PuzzleSurvivalResults(props: {
  result: PuzzleChallengeResult;
  retry: () => void;
  retryResult: PuzzleChallengeResult | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const result = props.result;
  const outcome = () => {
    if (props.retryResult?.solved) return t`Missed puzzle solved`;
    if (props.retryResult?.wrong) return t`Wrong move on retry`;
    if (result.wrong)
      return t`Wrong move on puzzle ${result.solved + result.invalid + 1}`;
    return result.completed ? t`All puzzles played` : t`Streak ended`;
  };
  return (
    <Section purpose="report">
      <Narrative purpose="result" update="event">
        {outcome()}
      </Narrative>
      <Narrative purpose="guidance">
        <Trans>Final streak: {result.solved}</Trans>
      </Narrative>
      <Show when={result.invalid > 0}>
        <Narrative purpose="guidance">
          <Trans>Unavailable puzzles excluded: {result.invalid}</Trans>
        </Narrative>
      </Show>
      <Show when={result.retry.length > 0 && !props.retryResult?.solved}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Retry missed puzzle`}
          run={props.retry}
        />
      </Show>
    </Section>
  );
}
