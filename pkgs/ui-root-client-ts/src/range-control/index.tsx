import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { createChange, definePrimitive } from '@ui-sdk/core';
import { usePrimitive } from '@ui-sdk/solid/primitive';
import { useUiCue } from '../theme-context/index';
import styles from './range-control.module.css';

export type RangeControlProps = {
  label: string;
  min: number;
  max: number;
  value: number;
  valueText?: string;
  step?: number;
  disabled?: boolean;
  onInput: (value: number) => void;
  onCommit?: () => void;
  /** Sound and haptic cues emitted while adjusting ('none' suppresses slider cues). */
  cue?: 'default' | 'none' | undefined;
  /**
   * `vertical` stands the control upright, `min` at the top, filling the
   * height its row gives it: for a value that moves up and down (a paddle).
   */
  orientation?: 'horizontal' | 'vertical' | undefined;
  /**
   * `vertical` only: drawn as a paddle's lane beside a court, so it reads
   * as the control for that paddle and never as a stray bar: a groove in
   * the court's colours whose thumb is a paddle in this player's colour.
   */
  paddle?: 'player1' | 'player2' | undefined;
  /**
   * With `paddle`: laid over the paddle's half of its court instead of
   * beside it, drawn as nothing but a focus ring around that half. The
   * court is the lane and a finger drags on it; keys and assistive
   * technology still reach this native slider.
   */
  overlay?: boolean | undefined;
  dataSet?: ComponentDataSet;
};

function useSliderCues(props: RangeControlProps): {
  readonly input: (value: number) => void;
  readonly commit: () => void;
} {
  const cue = useUiCue();
  let lastTicked: number | undefined;
  let adjusting = false;
  return {
    input: (value) => {
      if (value !== lastTicked) {
        lastTicked = value;
        adjusting = true;
        if (props.cue !== 'none') cue('tick');
      }
      props.onInput(value);
    },
    commit: () => {
      if (adjusting) {
        adjusting = false;
        if (props.cue !== 'none') cue('commit');
      }
      props.onCommit?.();
    },
  };
}

type RangeFacts = {
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onValueChange: (value: number) => void;
  onValueCommit: () => void;
};
function rangeState({ value, min, max, step, disabled }: RangeFacts) {
  return { value, min, max, step, disabled };
}
const nativeRange = definePrimitive({
  name: 'slider',
  options: {
    value: 'number',
    min: 'number',
    max: 'number',
    step: 'number',
    disabled: 'boolean',
    onValueChange: 'callback',
    onValueCommit: 'callback',
  },
  controlled: ['value'],
  commits: ['value'],
  state: rangeState,
  sync: rangeState,
  api: (context) => {
    const change = createChange(context);
    return {
      setValue(value: unknown) {
        const input = context.element('root');
        if (
          !(input instanceof HTMLInputElement) ||
          input.disabled ||
          typeof value !== 'number' ||
          !Number.isFinite(value)
        )
          return;
        const original = input.value;
        input.valueAsNumber = value;
        const next = input.valueAsNumber;
        input.value = original;
        if (next !== context.options().value)
          change('value', next, { reason: 'imperative' });
      },
    };
  },
  agent: { actions: ['setValue'] },
  slots: (slot) => ({ root: slot({}) }),
});
/** Native keyboard and pointer seeking with the shared control size and palette. */
export function RangeControl(props: RangeControlProps) {
  const { input, commit } = useSliderCues(props);
  const control = usePrimitive(nativeRange, () => ({
    value: props.value,
    min: props.min,
    max: Math.max(props.min, props.max),
    step: props.step ?? 1,
    disabled: props.disabled === true,
    onValueChange: input,
    onValueCommit: commit,
  }));
  return (
    <input
      {...control.slot('root')}
      class={
        props.orientation === 'vertical'
          ? `box accent-tint bg-transparent cursor-pointer ${styles['vertical']}`
          : `box w-full min-h-11 accent-tint bg-transparent cursor-pointer ${styles['horizontal']}`
      }
      aria-orientation={props.orientation}
      data-paddle={props.orientation === 'vertical' ? props.paddle : undefined}
      data-overlay={
        props.orientation === 'vertical' && props.overlay === true
          ? 'true'
          : undefined
      }
      {...dataAttrs({ component: 'RangeControl', ...props.dataSet })}
      type="range"
      aria-label={props.label}
      aria-valuetext={props.valueText}
      min={props.min}
      max={Math.max(props.min, props.max)}
      value={props.value}
      step={props.step ?? 1}
      disabled={props.disabled}
      onInput={(event) => input(event.currentTarget.valueAsNumber)}
      onChange={commit}
    />
  );
}
