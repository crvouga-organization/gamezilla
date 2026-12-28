import {
  ACTIVITY_PETAL_SHAPES,
  ACTIVITY_PETALS,
  ACTIVITY_VIEWBOX,
  petalTransform,
} from '@platform/ui-shared/activity-indicator';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { useSharedSpinnerDelay } from '../spinner-context/index';
import styles from './spinner.module.css';

export function SpinnerPetals(): JSX.Element {
  const delay = useSharedSpinnerDelay();
  return (
    <svg
      class={`${styles['petals']} size-full`}
      data-activity-motion=""
      viewBox={ACTIVITY_VIEWBOX}
      fill="currentColor"
      aria-hidden="true"
      style={delay === undefined ? undefined : { 'animation-delay': delay }}
    >
      <ActivityPetals />
    </svg>
  );
}

export function ActivityPetals(props: {
  readonly revealed?: number;
}): JSX.Element {
  return (
    <For each={ACTIVITY_PETAL_SHAPES}>
      {(petal, index) => (
        <rect
          x={petal.x}
          y={petal.y}
          width={petal.width}
          height={petal.height}
          rx={petal.radius}
          transform={petalTransform(petal)}
          opacity={
            index() < (props.revealed ?? ACTIVITY_PETALS) ? petal.opacity : 0.14
          }
        />
      )}
    </For>
  );
}
