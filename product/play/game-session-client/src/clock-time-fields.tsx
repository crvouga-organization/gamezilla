import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import {
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { createUniqueId, Show } from 'solid-js';

function validMinutes(value: string) {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 180;
}

function validIncrement(value: string) {
  return /^\d+$/.test(value) && Number(value) <= 60;
}

export function validClock(minutes: string, increment: string) {
  return validMinutes(minutes) && validIncrement(increment);
}

type TableClock = {
  readonly minutes: number;
  readonly increment: number;
  readonly save: () => void;
};

export function ClockTimeFields(props: {
  readonly minutes: string;
  readonly increment: string;
  readonly onMinutes: (value: string) => void;
  readonly onIncrement: (value: string) => void;
  readonly table?: TableClock;
}) {
  const valid = () => validClock(props.minutes, props.increment);
  const commit = () => {
    if (valid()) props.table?.save();
  };
  const prefix = () => (props.table ? 'game-session-' : 'friend-custom-');
  const savedId = createUniqueId();
  const describedBy = () => (props.table && !valid() ? savedId : undefined);
  return (
    <Section purpose="sequence">
      <Related relationship="attributes">
        <Field
          meaning="number"
          label={<Trans>Minutes per side</Trans>}
          value={props.minutes}
          describedBy={describedBy()}
          help={t`1 to 180 minutes`}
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
          describedBy={describedBy()}
          help={t`0 to 60 seconds`}
          error={
            validIncrement(props.increment)
              ? undefined
              : t`Enter a whole number from 0 to 60.`
          }
          onEdit={props.onIncrement}
          onCommit={commit}
          dataSet={{ testid: prefix() + 'increment' }}
        />
      </Related>
      <Show when={props.table}>
        {(table) => (
          <ClockSaveHint valid={valid()} table={table()} id={savedId} />
        )}
      </Show>
    </Section>
  );
}

function savedClock({ minutes, increment }: TableClock) {
  if (minutes === 0) return t`Start game is still untimed.`;
  return t`Start game uses ${minutes} min + ${increment} sec per move.`;
}

function ClockSaveHint(props: {
  readonly valid: boolean;
  readonly table: TableClock;
  readonly id: string;
}) {
  return (
    <Show
      when={props.valid}
      fallback={
        <Section purpose="confirmation">
          <Narrative purpose="metadata" id={props.id} update="event">
            {savedClock(props.table)}
          </Narrative>
        </Section>
      }
    >
      <Narrative purpose="metadata">
        <Trans>Each time is saved as you leave its field.</Trans>
      </Narrative>
    </Show>
  );
}
