import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { createSignal, Show } from 'solid-js';
import { ClockTimeFields, validClock } from './clock-time-fields';

const clocks = [
  { key: 'none', minutes: 0, increment: 0 },
  { key: '3+2', minutes: 3, increment: 2 },
  { key: '5+0', minutes: 5, increment: 0 },
  { key: '10+0', minutes: 10, increment: 0 },
];
export function createClockChoice(flexible = false) {
  const [time, setTime] = createSignal(flexible ? 'any' : 'none');
  const [minutes, updateMinutes] = createSignal('5');
  const [increment, setIncrement] = createSignal('0');

  const selection = () => {
    if (time() === 'custom')
      return validClock(minutes(), increment())
        ? { minutes: Number(minutes()), increment: Number(increment()) }
        : null;
    const preset = clocks.find((item) => item.key === time());
    return preset
      ? { minutes: preset.minutes, increment: preset.increment }
      : undefined;
  };
  return {
    time,
    setTime,
    minutes,
    updateMinutes,
    increment,
    setIncrement,
    flexible,
    selection,
  };
}
export function ClockChoice(props: {
  choices: ReturnType<typeof createClockChoice>;
}) {
  const prefix = () =>
    props.choices.flexible ? 'tournament-time-' : 'friend-time-';
  return (
    <>
      <Choice
        purpose="mode"
        label={<Trans>Time control</Trans>}
        value={props.choices.time()}
        change={(value) => props.choices.setTime(value)}
        options={[
          ...(props.choices.flexible
            ? [{ key: 'any', label: t`Any clock`, testid: prefix() + 'any' }]
            : []),
          ...clocks.map(({ key, minutes }) => ({
            key,
            label: minutes === 0 ? t`Untimed` : key,
            testid: prefix() + key,
          })),
          { key: 'custom', label: t`Custom`, testid: prefix() + 'custom' },
        ]}
      />
      <Show when={props.choices.time() === 'custom'}>
        <ClockTimeFields
          minutes={props.choices.minutes()}
          increment={props.choices.increment()}
          onMinutes={(value) => props.choices.updateMinutes(value)}
          onIncrement={(value) => props.choices.setIncrement(value)}
        />
      </Show>
    </>
  );
}
