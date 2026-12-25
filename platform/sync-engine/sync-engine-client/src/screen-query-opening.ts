import type { Assert } from '@platform/assert-shared/assert';
import { hotAssert } from '@platform/assert-shared/hot-asserts';
import type { Timers } from '@platform/clock-shared/types';
import {
  createContext,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';

export type ScreenQueryOpeningValue = Timers | (() => Timers | null) | null;

export const ScreenQueryOpening = createContext<ScreenQueryOpeningValue>(null);

export function resolveScreenQueryOpening(
  value: ScreenQueryOpeningValue
): Timers | null {
  return typeof value === 'function' ? untrack(value) : value;
}

export function observeQueryRead(
  subscribe: (notify: () => void) => () => void,
  answered: () => boolean,
  timers: Timers | null
) {
  const [changes, setChanges] = createSignal(0);
  let finish: (() => void) | undefined;
  let subscriptionReady = false;
  const unsubscribe = subscribe(() => {
    if (!subscriptionReady) return;
    if (finish && answered()) finish();
    setChanges((count) => count + 1);
  });
  subscriptionReady = true;
  onCleanup(unsubscribe);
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
