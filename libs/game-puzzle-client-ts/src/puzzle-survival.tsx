import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { SprintResult } from './puzzle-sprint';

export function SurvivalRules(): JSX.Element {
  return (
    <Narrative purpose="guidance">
      <Trans>
        Solve full lines from your past rated puzzles. Take as long as you like.
        The first wrong move ends your streak. Your rating stays the same.
      </Trans>
    </Narrative>
  );
}

export function SurvivalResults(props: {
  result: SprintResult;
  retry: () => void;
  retryResult: SprintResult | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const outcome = () => {
    if (props.retryResult?.solved) return t`Missed puzzle solved`;
    if (props.retryResult?.wrong) return t`Wrong move on retry`;
    if (props.result.wrong)
      return t`Wrong move on puzzle ${props.result.solved + props.result.invalid + 1}`;
    return props.result.completed ? t`All puzzles played` : t`Streak ended`;
  };
  return (
    <Section purpose="report">
      <Narrative purpose="result" update="event">
        {outcome()}
      </Narrative>
      <Narrative purpose="guidance">
        <Trans>Final streak: {props.result.solved}</Trans>
      </Narrative>
      <Show when={props.result.invalid > 0}>
        <Narrative purpose="guidance">
          <Trans>Unavailable puzzles excluded: {props.result.invalid}</Trans>
        </Narrative>
      </Show>
      <Show when={props.result.retry.length > 0 && !props.retryResult?.solved}>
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
