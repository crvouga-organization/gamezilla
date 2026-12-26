import type { Assert } from '@platform/assert-shared/assert';
import { hotAssert } from '@platform/assert-shared/hot-asserts';
import type { Timers } from '@platform/clock-shared/types';
import {
  observeWhileActive,
  type ScreenActivity,
} from '@platform/solid-context-client/screen-activity';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';

export type ScreenQueryOpeningValue = Timers | (() => Timers | null) | null;

export const ScreenQueryOpening = createContext<ScreenQueryOpeningValue>(null);

export function resolveScreenQueryOpening(
  value: ScreenQueryOpeningValue
): Timers | null {
  return typeof value === 'function' ? untrack(value) : value;
}

export const LiveQueryScope = createContext(false);

export function observeScreenQuery<T>(
  connect: (activity: ScreenActivity | null) => Accessor<T>,
  initial: () => T
): Accessor<T> {
  return useContext(LiveQueryScope)
    ? connect(null)
    : observeWhileActive(connect, initial);
}

export function observeQueryRead(
  subscribe: (notify: () => void) => () => void,
  answered: () => boolean,
  timers: Timers | null
) {
  return observeScreenQuery(
    (activity) =>
      connectRead(subscribe, answered, timers, { refresh: activity?.refresh }),
    () => 0
  );
}

export function connectRead(
  subscribe: (notify: () => void) => () => void,
  answered: () => boolean,
  timers: Timers | null,
  {
    refresh,
    immediate,
  }: { refresh: ScreenActivity['refresh']; immediate?: () => boolean }
) {
  const [changes, setChanges] = createSignal(0);
  let finish: (() => void) | undefined;
  let subscriptionReady = false;
  let cancel: (() => void) | undefined;
  const publish = () => {
    cancel = undefined;
    if (subscriptionReady) setChanges((count) => count + 1);
  };
  let ready = false;
  function hydrate(urgent: boolean) {
    const hydrated = answered();
    ready = !!refresh && hydrated;
    if (urgent) cancel?.();
    if (finish && hydrated) finish();
    else if (!urgent && hydrated && refresh?.initial) {
      cancel = refresh.initial(publish);
      return;
    }
    publish();
  }
  const unsubscribe = subscribe(() => {
    if (!subscriptionReady) return;
    const urgent = immediate?.();
    if (cancel && !urgent) return;
    if (!urgent && ready && refresh) {
      cancel = refresh(publish);
      return;
    }
    hydrate(urgent === true);
  });
  ready = !!refresh && answered();
  subscriptionReady = true;
  onCleanup(() => {
    subscriptionReady = false;
    cancel?.();
    unsubscribe();
  });
  const opening = createMemo(() => {
    if (!timers || answered()) return true;
    return new Promise<boolean>((resolve) => {
      const timeout = timers.setTimeout(() => finish?.(), 750);
      finish = () => {
        timers.clearTimeout(timeout);
        finish = undefined;
        resolve(true);
      };
      onCleanup(finish);
    });
  });
  return readWhenOpen(opening, timers, changes);
}

function readWhenOpen(
  opening: Accessor<boolean>,
  timers: Timers | null,
  changes: Accessor<number>
) {
  return () => {
    const result = opening();
    if (!timers) {
      const check: Assert = hotAssert();
      check.ok(
        result === true,
        'In-app query read must never suspend navigation when ScreenQueryOpening is inactive'
      );
    }
    return changes();
  };
}
