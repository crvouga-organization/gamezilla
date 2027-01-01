import { useClock } from '@platform/clock-client/solid';
import {
  ACTIVITY_REVOLUTION_MS,
  LOADING_REVEAL_MS,
} from '@platform/ui-shared/activity-indicator';
import type { JSX } from '@solidjs/web';
import { createContext, onCleanup, useContext } from 'solid-js';

export const SPIN_DURATION_MS = ACTIVITY_REVOLUTION_MS;

type Wait = { readonly since: number; element: Element | undefined };

type Waits = {
  readonly now: () => number;
  readonly elapsed: () => number;
  readonly join: (wait: Wait) => () => void;
};

function onScreen({ element }: Wait): boolean {
  if (element?.isConnected !== true) return false;
  return element.checkVisibility?.() ?? true;
}

function createWaits(now: () => number): Waits {
  const active = new Set<Wait>();
  let ended: { readonly since: number; readonly at: number } | undefined;
  return {
    now,
    elapsed: () => {
      const starts = [...active].filter(onScreen).map((wait) => wait.since);
      if (ended !== undefined && now() - ended.at <= LOADING_REVEAL_MS)
        starts.push(ended.since);
      return starts.length === 0 ? 0 : now() - Math.min(...starts);
    },
    join: (wait) => {
      active.add(wait);
      return () => {
        active.delete(wait);
        ended = { since: wait.since, at: now() };
      };
    },
  };
}

type SpinnerContextValue = {
  phaseOffsetMs: () => number;
  quietActivity: () => boolean;
  waits: Waits;
};

const SpinnerContext = createContext<SpinnerContextValue | null>(null);

/**
 * `SpinnerProvider` -- keeps spinner rotation phase continuous across remounts.
 *
 * CSS animations restart from 0° whenever an element mounts, so swapping
 * between sibling loading states (list → detail → list) visibly snaps the
 * petals back. The provider records one origin timestamp from the injected
 * `Clock`; every `Spinner` under it starts its animation with a negative
 * `animation-delay` equal to the elapsed phase, so all instances share one
 * virtual timeline. It also joins waits that follow one another, such as a
 * screen's code and then its data, into one: see {@link useContinuousWait}.
 * Opt-in: without a provider each spinner starts at 0°.
 */
export function SpinnerProvider(props: {
  children: JSX.Element;
  quietActivity?: (() => boolean) | undefined;
}): JSX.Element {
  const clock = useClock();
  const origin = clock.now();
  const value: SpinnerContextValue = {
    quietActivity: () => props.quietActivity?.() ?? false,
    waits: createWaits(() => clock.now()),
    phaseOffsetMs: () => (clock.now() - origin) % SPIN_DURATION_MS,
  };
  return <SpinnerContext value={value}>{props.children}</SpinnerContext>;
}

export function useSharedSpinnerDelay(): string | undefined {
  const ctx = useContext(SpinnerContext);
  if (ctx === null) return undefined;
  const offset = ctx.phaseOffsetMs();
  return offset === 0 ? undefined : `-${offset}ms`;
}

export function quietActivityAtMount(): boolean {
  return useContext(SpinnerContext)?.quietActivity() ?? false;
}

/** Whether a wait is already showing, so the next one should look the same. */
export function waitAlreadyShown(): boolean {
  const waits = useContext(SpinnerContext)?.waits;
  return waits !== undefined && waits.elapsed() >= LOADING_REVEAL_MS;
}

/**
 * One wait as the person sees it. A wait that takes over from another carries
 * on from where that one was: it stays hidden for what is left of the reveal
 * delay, or shows at once when the one before already did, so a chain of
 * loads never blinks.
 */
export function useContinuousWait(): {
  readonly ref: (element: Element) => void;
  readonly delay: (afterMs: number) => string;
} {
  const waits = useContext(SpinnerContext)?.waits;
  const elapsed = waits?.elapsed() ?? 0;
  const wait: Wait = {
    since: (waits?.now() ?? 0) - elapsed,
    element: undefined,
  };
  if (waits !== undefined) onCleanup(waits.join(wait));
  return {
    ref: (element) => {
      wait.element = element;
    },
    delay: (afterMs) => `${afterMs - elapsed}ms`,
  };
}
