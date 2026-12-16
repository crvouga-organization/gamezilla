import { NumberStepper } from '@pkgs/ui-root-client-ts/number-stepper';
import type { JSX } from '@solidjs/web';

type QuantityProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean | undefined;
  testId: string;
} & (
  | { meaning: 'count'; step?: never }
  | { meaning: 'rating' | 'adjustment'; step: number }
);

export function Quantity(props: QuantityProps): JSX.Element {
  return (
    <NumberStepper
      label={props.label}
      value={props.value}
      onChange={props.onChange}
      min={props.min}
      max={props.max}
      step={props.meaning === 'count' ? 1 : props.step}
      disabled={props.disabled}
      dataSet={{ testid: props.testId }}
    />
  );
}
