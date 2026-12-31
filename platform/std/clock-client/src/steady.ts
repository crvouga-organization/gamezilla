import { isEqual } from '@platform/equal-shared/is-equal';
import {
  type Accessor,
  createEffect,
  createMemo,
  createRenderEffect,
  createRoot,
  createSignal,
  onCleanup,
  type Signal,
  type SignalOptions,
  untrack,
} from 'solid-js';

export function createSteadyMemo<T>(
  read: (previous: T | undefined) => T
): Accessor<T> {
  return createMemo<T>(read, { equals: isEqual });
}

export function createAnsweredMemo<T extends object>(
  read: Accessor<T>
): Accessor<T> {
  const answered = createMemo<T | undefined>(read);
  return () => answered() ?? read();
}

type EffectOptions<T> = {
  readonly defer?: boolean;
  readonly equals?: (before: T, after: T) => boolean;
};

type Effect<T> = (
  value: T,
  previous: T | undefined
) => (() => void) | undefined | void;

function onlyWhenChanged<T>(
  effect: Effect<T>,
  equals: (before: T, after: T) => boolean
): (value: T, previous: T | undefined) => void {
  let seen: { readonly value: T } | undefined;
  let undo: (() => void) | undefined;
  const undoLast = (): void => {
    const last = undo;
    undo = undefined;
    last?.();
  };
  createRoot(() => onCleanup(undoLast));
  return (value, previous) => {
    if (seen !== undefined && equals(seen.value, value)) return;
    seen = { value };
    undoLast();
    undo = effect(value, previous) ?? undefined;
  };
}

type CreateEffect = <T>(
  compute: Accessor<T>,
  effect: (value: T, previous: T | undefined) => void,
  options: { readonly defer: boolean }
) => void;

function steadily(create: CreateEffect) {
  return <T>(
    compute: (previous: T | undefined) => T,
    effect: Effect<T>,
    { defer = false, equals = isEqual }: EffectOptions<T> = {}
  ): void => {
    const value = createMemo<T>(compute, { equals });
    create(value, onlyWhenChanged(effect, equals), { defer });
  };
}

export const createSteadyEffect = steadily(createEffect);

export const createSteadyRenderEffect = steadily(createRenderEffect);

export function createSteadySignal<T>(subject: Accessor<T>): Signal<T>;
export function createSteadySignal<S, T>(
  subject: Accessor<S>,
  start: (subject: S, previous: T | undefined) => T,
  options?: SignalOptions<T>
): Signal<T>;
export function createSteadySignal<T>(
  subject: Accessor<T>,
  start: (subject: T, previous: T | undefined) => T = (current) => current,
  options?: SignalOptions<T>
): Signal<T> {
  const steady = createSteadyMemo(subject);
  return createSignal<T>((previous) => {
    const current = steady();
    return untrack(() => start(current, previous));
  }, options);
}

export function createSteadyProps<T extends object>(props: T): T {
  const steady: T = Object.create(null);
  for (const [name, { get }] of Object.entries(
    Object.getOwnPropertyDescriptors(props)
  ))
    Object.defineProperty(steady, name, {
      configurable: true,
      enumerable: true,
      get:
        get === undefined
          ? () => Reflect.get(props, name)
          : createMemo(() => Reflect.get(props, name), {
              equals: isEqual,
              lazy: true,
            }),
    });
  return steady;
}
