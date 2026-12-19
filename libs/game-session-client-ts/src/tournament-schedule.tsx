import { t } from '@lingui/core/macro';
import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { createEffect, createSignal, Show } from 'solid-js';

export function createStartDelay() {
  const [value, change] = createSignal('0');
  const [minutes, edit] = createSignal('30');
  const delay = () => {
    if (value() !== 'custom') return Number(value());
    const count = Number(minutes());
    return /^\d+$/.test(minutes()) && count >= 1 && count <= 10080
      ? count
      : null;
  };
  return { value, change, minutes, edit, delay };
}

export function StartDelay(props: {
  choice: ReturnType<typeof createStartDelay>;
}) {
  const choice = props.choice;
  return (
    <>
      <Choice
        purpose="mode"
        label={<Trans>Earliest start</Trans>}
        value={choice.value()}
        change={choice.change}
        options={[
          { key: '0', label: t`Any time`, testid: 'tournament-delay-0' },
          { key: '5', label: t`5 min`, testid: 'tournament-delay-5' },
          { key: '60', label: t`1 hour`, testid: 'tournament-delay-60' },
          { key: '1440', label: t`24 hours`, testid: 'tournament-delay-1440' },
          {
            key: 'custom',
            label: t`Custom`,
            testid: 'tournament-delay-custom',
          },
        ]}
      />
      <Show when={choice.value() === 'custom'}>
        <Section purpose="form">
          <Field
            meaning="number"
            label={<Trans>Minutes after registration opens</Trans>}
            value={choice.minutes()}
            invalid={choice.delay() === null}
            error={
              choice.delay() === null
                ? t`Enter a whole number from 1 to 10080 (7 days).`
                : undefined
            }
            onEdit={choice.edit}
            dataSet={{ testid: 'tournament-delay-minutes' }}
          />
        </Section>
      </Show>
      <Show when={choice.value() !== '0'}>
        <Narrative purpose="metadata">
          <Trans>
            Players can join immediately. The host starts play after the wait.
          </Trans>
        </Narrative>
      </Show>
    </>
  );
}

export function useStartReady(startsAt: () => number | undefined) {
  const clock = useClock();
  const timers = useTimers();
  const [readyAt, markReady] = createSignal<number>();
  createEffect(startsAt, (at) => {
    if (at === undefined) return;
    const remaining = at - clock.now();
    if (remaining <= 0) {
      markReady(at);
      return;
    }
    const timer = timers.setTimeout(() => markReady(at), remaining);
    return () => timers.clearTimeout(timer);
  });
  return () => startsAt() === undefined || readyAt() === startsAt();
}

const START_FORMAT: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  timeZoneName: 'short',
};

function scheduledStart(at: number, locale: string) {
  const local = dateTimeFormat(locale, START_FORMAT).format(at);
  const utc = dateTimeFormat(locale, {
    ...START_FORMAT,
    timeZone: 'UTC',
  }).format(at);
  return local === utc
    ? t`Earliest start in your time zone · ${local}`
    : t`Earliest start in your time zone · ${local} (${utc})`;
}

export function Schedule(props: {
  startsAt: number | undefined;
  ready: boolean;
}) {
  const { i18n } = useLingui();
  return (
    <Show when={props.startsAt} keyed>
      {(at) => (
        <Narrative
          purpose="metadata"
          update="event"
          testId="tournament-schedule"
        >
          {scheduledStart(at, i18n().locale)}
          <Show when={props.ready}>
            {' · '}
            <Trans>The start time has arrived. Waiting for the host.</Trans>
          </Show>
        </Narrative>
      )}
    </Show>
  );
}
