import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Show } from 'solid-js';

function validMinutes(value: string) {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 180;
}

function validIncrement(value: string) {
  return /^\d+$/.test(value) && Number(value) <= 60;
}

export function validClock(minutes: string, increment: string) {
  return validMinutes(minutes) && validIncrement(increment);
}

export function ClockTimeFields(props: {
  readonly minutes: string;
  readonly increment: string;
  readonly onMinutes: (value: string) => void;
  readonly onIncrement: (value: string) => void;
  readonly onSave?: () => void;
  readonly timed?: boolean;
}) {
  const commit = () => {
    if (validClock(props.minutes, props.increment)) props.onSave?.();
  };
  const prefix = () => (props.onSave ? 'game-session-' : 'friend-custom-');
  return (
    <Section purpose="form">
      <Field
        meaning="number"
        label={<Trans>Minutes per side</Trans>}
        value={props.minutes}
        invalid={!validMinutes(props.minutes)}
        error={
          validMinutes(props.minutes)
            ? undefined
            : t`Enter a whole number from 1 to 180.`
        }
        onEdit={props.onMinutes}
        onCommit={commit}
        dataSet={{ testid: prefix() + 'minutes' }}
      />
      <Field
        meaning="number"
        label={<Trans>Seconds added after a move</Trans>}
        value={props.increment}
        invalid={!validIncrement(props.increment)}
        error={
          validIncrement(props.increment)
            ? undefined
            : t`Enter a whole number from 0 to 60.`
        }
        onEdit={props.onIncrement}
        onCommit={commit}
        dataSet={{ testid: prefix() + 'increment' }}
      />
      <Show when={props.onSave}>
        <ClockSaveHint
          valid={validClock(props.minutes, props.increment)}
          timed={props.timed === true}
        />
      </Show>
    </Section>
  );
}

function ClockSaveHint(props: { valid: boolean; timed: boolean }) {
  return (
    <Narrative purpose="metadata">
      <Show
        when={props.valid}
        fallback={
          <Trans>
            Correct the highlighted fields to apply a new time. The table keeps
            its previous clock.
          </Trans>
        }
      >
        <Show
          when={props.timed}
          fallback={<Trans>Choose Timed to apply this clock.</Trans>}
        >
          <Trans>Each time is saved as you leave its field.</Trans>
        </Show>
      </Show>
    </Narrative>
  );
}
