import { t } from '@lingui/core/macro';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import { createSignal, Show } from 'solid-js';
import { ClockTimeFields, validClock } from './clock-time-fields';

export function clockLabel(minutes: number, increment: number) {
  if (minutes === 0) return t`Untimed`;
  return increment === 0 ? t`${minutes} min` : t`${minutes} + ${increment}`;
}

export const CLOCK_PRESETS = [
  { key: 'none', minutes: 0, increment: 0 },
  { key: '3+2', minutes: 3, increment: 2 },
  { key: '5+0', minutes: 5, increment: 0 },
  { key: '10+0', minutes: 10, increment: 0 },
];
export function createClockChoice(flexible = false) {
  const [time, setTime] = createSignal(flexible ? 'any' : 'none');
  const [minutes, setMinutes] = createSignal('5');
  const [increment, setIncrement] = createSignal('0');

  const selection = () => {
    if (time() === 'custom')
      return validClock(minutes(), increment())
        ? { minutes: Number(minutes()), increment: Number(increment()) }
        : null;
    const preset = CLOCK_PRESETS.find((item) => item.key === time());
    return preset
      ? { minutes: preset.minutes, increment: preset.increment }
      : undefined;
  };
  return {
    time,
    setTime,
    minutes,
    setMinutes,
    increment,
    setIncrement,
    flexible,
    selection,
  };
}
export function ClockChoice(props: {
  choices: ReturnType<typeof createClockChoice>;
}) {
  const { time, setTime, minutes, setMinutes, increment, setIncrement } =
    props.choices;
  const prefix = props.choices.flexible ? 'tournament-time-' : 'friend-time-';
  return (
    <>
      <SetupChoice
        dataSet={{
          testid: props.choices.flexible ? 'tournament-time' : 'friend-time',
        }}
        label={t`Time control`}
        value={time()}
        change={setTime}
        options={[
          ...(props.choices.flexible
            ? [{ key: 'any', label: t`Any clock`, testid: prefix + 'any' }]
            : []),
          ...CLOCK_PRESETS.map(({ key, minutes, increment }) => ({
            key,
            label: clockLabel(minutes, increment),
            testid: prefix + key,
          })),
          { key: 'custom', label: t`Custom`, testid: prefix + 'custom' },
        ]}
      />
      <Show when={time() === 'custom'}>
        <ClockTimeFields
          minutes={minutes()}
          increment={increment()}
          onMinutes={setMinutes}
          onIncrement={setIncrement}
        />
      </Show>
    </>
  );
}
