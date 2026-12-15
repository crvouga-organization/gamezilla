import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  ACTIVITY_PETAL_SHAPES,
  ACTIVITY_PETALS,
  ACTIVITY_VIEWBOX,
  petalTransform,
} from '@pkgs/ui-root-shared-ts/activity-indicator';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { PullToRefreshPhase } from '@pkgs/ui-root-shared-ts/pull-to-refresh';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { Spinner } from '../spinner/index';
import { useOptionalReducedMotion } from '../theme-context/index';
import styles from './pull-to-refresh.module.css';

const INDICATOR_SIZE_PX = 32;
const PULL_ROTATION_DEG = 180;

export type PullToRefreshIndicatorProps = {
  readonly phase: PullToRefreshPhase;
  readonly distance: number;
  readonly progress: number;
  readonly armed: boolean;
};

function pullDialPetalOpacity(
  index: number,
  progress: number,
  baseOpacity: number
): number {
  const revealed = Math.ceil(progress * ACTIVITY_PETALS);
  if (index >= revealed) return 0.14;
  return baseOpacity;
}

function PullDial(props: {
  readonly progress: number;
  readonly reducedMotion: boolean;
}): JSX.Element {
  const rotation = (): string | undefined =>
    props.reducedMotion
      ? undefined
      : `rotate(${Math.round(props.progress * PULL_ROTATION_DEG)}deg)`;
  return (
    <span class={styles['dial']} aria-hidden="true">
      <svg
        class={styles['petals']}
        viewBox={ACTIVITY_VIEWBOX}
        fill="currentColor"
        aria-hidden="true"
        style={rotation() === undefined ? undefined : { transform: rotation() }}
      >
        <For each={ACTIVITY_PETAL_SHAPES}>
          {(petal, index) => (
            <rect
              x={petal.x}
              y={petal.y}
              width={petal.width}
              height={petal.height}
              rx={petal.radius}
              transform={petalTransform(petal)}
              opacity={pullDialPetalOpacity(
                index(),
                props.progress,
                petal.opacity
              )}
            />
          )}
        </For>
      </svg>
    </span>
  );
}

function indicatorStyle(
  phase: PullToRefreshPhase,
  distance: number,
  progress: number,
  armed: boolean
): JSX.CSSProperties {
  const y = Math.max(0, Math.round((distance - INDICATOR_SIZE_PX) / 2));
  if (phase === 'refreshing') {
    return {
      transform: `translate3d(0px, ${y}px, 0) scale(1)`,
      opacity: '1',
    };
  }
  if (phase === 'settling') {
    return {
      transform: 'translate3d(0px, 0px, 0) scale(0.75)',
      opacity: '0',
    };
  }
  const scale = armed ? 1.06 : Math.round((0.68 + progress * 0.32) * 100) / 100;
  const opacity = Math.min(1, Math.round(progress * 1.25 * 100) / 100);
  return {
    transform: `translate3d(0px, ${y}px, 0) scale(${scale})`,
    opacity: String(opacity),
  };
}

/**
 * Visual indicator shown at the top of a pull-to-refresh container while the
 * user is pulling down or a refresh is in flight. Matches `Spinner`'s 8-petal
 * recessed activity dial and switches to the live `Spinner` once triggered.
 */
export function PullToRefreshIndicator(
  props: PullToRefreshIndicatorProps
): JSX.Element {
  const { t } = useLingui();
  const reducedMotion = useOptionalReducedMotion();
  const visible = (): boolean =>
    props.phase === 'pulling' ||
    props.phase === 'refreshing' ||
    props.phase === 'settling';
  return (
    <Show when={visible()}>
      <div
        class={styles['indicatorTrack']}
        {...dataAttrs({
          component: 'PullToRefreshIndicator',
          phase: props.phase,
          armed: props.armed ? 'true' : 'false',
        })}
      >
        <div
          class={styles['indicator']}
          data-armed={props.armed ? 'true' : undefined}
          data-refreshing={props.phase === 'refreshing' ? 'true' : undefined}
          data-settling={props.phase === 'settling' ? 'true' : undefined}
          style={indicatorStyle(
            props.phase,
            props.distance,
            props.progress,
            props.armed
          )}
        >
          <Show
            when={props.phase === 'refreshing'}
            fallback={
              <PullDial
                progress={props.progress}
                reducedMotion={reducedMotion?.() === true}
              />
            }
          >
            <Spinner
              size="md"
              color="tint"
              dialOnly
              label={t`Refreshing…`}
              dataSet={{ component: 'PullToRefreshSpinner' }}
            />
          </Show>
        </div>
      </div>
    </Show>
  );
}
