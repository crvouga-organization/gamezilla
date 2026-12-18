import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useOptionalLingui } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  ACTIVITY_PETAL_SHAPES,
  ACTIVITY_PETALS,
  ACTIVITY_VIEWBOX,
  petalTransform,
} from '@pkgs/ui-root-shared-ts/activity-indicator';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  For,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { useOptionalReducedMotion } from '../theme-context/index';
import type { PullToRefreshPhase, ScreenRefreshHandler } from './state';
import type {
  PullToRefreshHandle,
  UsePullToRefreshOptions,
} from './use-pull-to-refresh';
import { usePullToRefresh as useRawPullToRefresh } from './use-pull-to-refresh';

export type { ScreenRefreshHandler } from './state';
export type {
  PullToRefreshContentAttrs,
  PullToRefreshHandle,
  PullToRefreshHostAttrs,
  UsePullToRefreshOptions,
} from './use-pull-to-refresh';

const REFRESH_FAILED_MESSAGE: MessageDescriptor = msg`Couldn’t refresh. Pull again to retry.`;
const REFRESHING_MESSAGE: MessageDescriptor = msg`Refreshing…`;

export function usePullToRefresh(
  options: UsePullToRefreshOptions
): PullToRefreshHandle {
  const lingui = useOptionalLingui();
  return useRawPullToRefresh({
    ...options,
    refreshFailedLabel:
      options.refreshFailedLabel ??
      (() =>
        lingui !== null
          ? lingui._(REFRESH_FAILED_MESSAGE)
          : (REFRESH_FAILED_MESSAGE.message ??
            'Couldn’t refresh. Pull again to retry.')),
  });
}

export const pullToRefreshStyles: Readonly<Record<string, string>> = {
  host: 'pullRefreshHost',
  content: 'pullRefreshContent',
};

const INDICATOR_SIZE_PX = 32;
const PULL_ROTATION_DEG = 180;

const ScreenRefreshContext = createContext<
  Accessor<ScreenRefreshHandler | undefined>
>(() => undefined);

export function ScreenRefreshProvider(props: {
  readonly value: ScreenRefreshHandler | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const read: Accessor<ScreenRefreshHandler | undefined> = () => props.value;
  return (
    <ScreenRefreshContext value={read}>{props.children}</ScreenRefreshContext>
  );
}

export function useScreenRefresh(): Accessor<ScreenRefreshHandler | undefined> {
  return useContext(ScreenRefreshContext);
}

type CollectionRefreshHost = {
  readonly handler: Accessor<ScreenRefreshHandler | undefined>;
  readonly claim: () => () => void;
};

const CollectionRefreshContext = createContext<CollectionRefreshHost | null>(
  null
);

export function createCollectionRefreshHost(
  handler: Accessor<ScreenRefreshHandler | undefined>
): {
  readonly host: CollectionRefreshHost;
  readonly claimed: Accessor<boolean>;
} {
  const [claims, setClaims] = createSignal(0);
  const claim = (): (() => void) => {
    setClaims((n) => n + 1);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      setClaims((n) => Math.max(0, n - 1));
    };
  };
  return {
    host: { handler, claim },
    claimed: () => claims() > 0,
  };
}

export function CollectionRefreshProvider(props: {
  readonly host: CollectionRefreshHost;
  readonly children: JSX.Element;
}): JSX.Element {
  const host = untrack(() => props.host);
  return (
    <CollectionRefreshContext value={host}>
      {props.children}
    </CollectionRefreshContext>
  );
}

export function useClaimCollectionRefresh(
  enabled: Accessor<boolean> = () => true
): Accessor<ScreenRefreshHandler | undefined> {
  const host = useContext(CollectionRefreshContext);
  createEffect(enabled, (shouldClaim) =>
    host === null || !shouldClaim ? undefined : host.claim()
  );
  return () => (host === null || !enabled() ? undefined : host.handler());
}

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
  readonly spinning: boolean;
  readonly reducedMotion: boolean;
  readonly label?: string | undefined;
}): JSX.Element {
  const rotation = (): string | undefined =>
    props.spinning || props.reducedMotion
      ? undefined
      : `rotate(${Math.round(props.progress * PULL_ROTATION_DEG)}deg)`;
  return (
    <span
      class="pullRefreshDial"
      role={props.label === undefined ? undefined : 'status'}
      aria-label={props.label}
      aria-live={props.label === undefined ? undefined : 'polite'}
      aria-hidden={props.label === undefined ? 'true' : undefined}
      data-component={
        props.label === undefined ? undefined : 'PullToRefreshSpinner'
      }
      data-activity-indicator={props.spinning ? '' : undefined}
      data-spinning={props.spinning ? 'true' : undefined}
    >
      <svg
        class={props.spinning ? 'pullRefreshSpinning' : 'pullRefreshPetals'}
        data-activity-motion={props.spinning ? '' : undefined}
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
              opacity={
                props.spinning
                  ? petal.opacity
                  : pullDialPetalOpacity(index(), props.progress, petal.opacity)
              }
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

function PullToRefreshIndicatorTrack(
  props: PullToRefreshIndicatorProps
): JSX.Element {
  const lingui = useOptionalLingui();
  const reducedMotion = useOptionalReducedMotion();
  const [settledFromRefresh, setSettledFromRefresh] = createSignal(false);
  createEffect(
    () => props.phase,
    (phase) => {
      if (phase === 'refreshing') setSettledFromRefresh(true);
      else if (phase !== 'settling') setSettledFromRefresh(false);
    }
  );
  const spinning = (): boolean =>
    props.phase === 'refreshing' ||
    (props.phase === 'settling' && settledFromRefresh());
  return (
    <div
      class="pullRefreshTrack"
      {...dataAttrs({
        component: 'PullToRefreshIndicator',
        phase: props.phase,
        armed: props.armed ? 'true' : 'false',
      })}
    >
      <div
        class="pullRefreshIndicator"
        data-armed={props.armed ? 'true' : undefined}
        data-refreshing={spinning() ? 'true' : undefined}
        data-settling={props.phase === 'settling' ? 'true' : undefined}
        style={indicatorStyle(
          props.phase,
          props.distance,
          props.progress,
          props.armed
        )}
      >
        <PullDial
          progress={props.progress}
          spinning={spinning()}
          reducedMotion={reducedMotion?.() === true}
          label={
            props.phase === 'refreshing'
              ? lingui !== null
                ? lingui._(REFRESHING_MESSAGE)
                : (REFRESHING_MESSAGE.message ?? 'Refreshing…')
              : undefined
          }
        />
      </div>
    </div>
  );
}

/**
 * Visual indicator shown at the top of a pull-to-refresh container while the
 * user is pulling down or a refresh is in flight. Matches `Spinner`'s 8-petal
 * recessed activity dial and transitions seamlessly into spinning on release
 * without reveal-delay flicker.
 */
export function PullToRefreshIndicator(
  props: PullToRefreshIndicatorProps
): JSX.Element {
  const visible = (): boolean =>
    props.phase === 'pulling' ||
    props.phase === 'refreshing' ||
    props.phase === 'settling';
  return (
    <Show when={visible()}>
      <PullToRefreshIndicatorTrack
        phase={props.phase}
        distance={props.distance}
        progress={props.progress}
        armed={props.armed}
      />
    </Show>
  );
}
