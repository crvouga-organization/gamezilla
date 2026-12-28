import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  ACTIVITY_PETAL_SHAPES,
  ACTIVITY_PETALS,
  ACTIVITY_VIEWBOX,
  petalTransform,
} from '@platform/ui-shared/activity-indicator';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { ColorTone } from '@platform/ui-shared/token-names';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { spaced } from '../layout-classes';
import {
  quietActivityAtMount,
  useSharedSpinnerDelay,
} from '../spinner-context/index';
import { toneClass } from '../text-classes';

import styles from './spinner.module.css';

type SpinnerSize = 'sm' | 'md' | 'lg';

type SpinnerColor = Exclude<ColorTone, 'inherit'> | 'current';

export type SpinnerProps = {
  /** Default `md` (24px). */
  size?: SpinnerSize | undefined;
  /** Default `tint`. */
  color?: SpinnerColor | undefined;
  /** Accessible name. Defaults to a localized "Loading…". */
  label?: string | undefined;
  /**
   * Hide from assistive tech. Use inside controls that already announce
   * busy-ness (`aria-busy` buttons) so the spinner does not pollute the name.
   */
  decorative?: boolean | undefined;
  /**
   * While activity is quiet, keep the dial instead of writing the label out.
   * For a slot with no room for words, such as a bar. The dial still steps.
   */
  dialOnly?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

const SIZE: Readonly<Record<SpinnerSize, string>> = {
  sm: 'size-4',
  md: 'size-6',
  lg: 'size-10',
};

function colorClass(color: SpinnerColor): string {
  return color === 'current' ? '' : toneClass(color);
}

function spinnerClass(
  decorative: boolean,
  size: SpinnerSize,
  color: SpinnerColor
): string {
  return spaced([
    'box items-center justify-center rounded-full',
    decorative ? '' : 'loadingReveal',
    styles['socket'] ?? '',
    SIZE[size],
    colorClass(color),
  ]);
}

function spinnerAccessibility(
  decorative: boolean,
  label: string
): JSX.HTMLAttributes<HTMLSpanElement> {
  if (decorative) return { 'aria-hidden': 'true' };
  return { role: 'status', 'aria-label': label, 'aria-live': 'polite' };
}

/**
 * `Spinner` -- the one activity indicator: a recessed activity dial with eight short ticks
 * that advance in discrete steps once per second. Every loading
 * indicator in the product is this component: `Button`'s loading face,
 * `LoadingState` and the FAB.
 *
 * - `size`: `sm` (16, inside controls and rows), `md` (24, default, inline
 *   in a section), `lg` (40, alone on a whole screen).
 * - `color`: a text tone; defaults to `tint`. `current` takes the
 *   surrounding text color (inside a filled button).
 * - `label`: the accessible name ("Loading…" when unset). `decorative`
 *   hides it from assistive tech where the host already says it is busy.
 * - `dialOnly`: never write the label out. Quiet activity (before the first
 *   interaction after a cold load) otherwise shows it as text. The dial,
 *   whenever it is on screen, steps.
 *
 * A standalone spinner stays invisible until it has outlasted the reveal
 * delay (`loadingReveal`), so a wait the device answers at once never
 * flashes; a `decorative` one sits in a control that owns its own timing.
 * The step is the status, so reduced motion does not hold the ring still.
 * Mount under a {@link SpinnerProvider} to keep the phase continuous when
 * sibling loading states swap.
 *
 * @example
 * ```tsx
 * <Spinner />
 * <Spinner label={t`Loading puzzles`} />
 * <Spinner size="sm" color="current" decorative />
 * ```
 */
export function Spinner(props: SpinnerProps): JSX.Element {
  const { t } = useLingui();
  const quiet = quietActivityAtMount();
  const label = (): string => props.label ?? t`Loading…`;
  return (
    <Show
      when={!quiet || props.dialOnly === true}
      fallback={
        <Show when={props.decorative !== true}>
          <span role="status" class="text textCaption">
            {label()}
          </span>
        </Show>
      }
    >
      <span
        class={spinnerClass(
          props.decorative === true,
          props.size ?? 'md',
          props.color ?? 'tint'
        )}
        {...dataAttrs({
          component: 'Spinner',
          size: props.size ?? 'md',
          ...props.dataSet,
        })}
        data-activity-indicator=""
        {...spinnerAccessibility(props.decorative === true, label())}
      >
        <SpinnerPetals />
      </span>
    </Show>
  );
}

const activityScale = {
  sync: 'sm',
  operation: 'sm',
  identity: 'md',
  preview: 'lg',
} as const;
export function PendingActivity(
  props: Pick<SpinnerProps, 'label' | 'decorative' | 'dataSet'> & {
    scope: keyof typeof activityScale;
  }
): JSX.Element {
  return (
    <Spinner
      size={activityScale[props.scope]}
      dialOnly={props.scope === 'sync'}
      label={props.label}
      decorative={props.decorative}
      dataSet={props.dataSet}
    />
  );
}

/** Renders a decorative spinner synchronized with the nearest shared animation clock. */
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

/** Draws the indicator inside an SVG, dimming petals beyond the revealed count. */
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
