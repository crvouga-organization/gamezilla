import { useTimers } from '@platform/clock-client/solid';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  mapArray,
  untrack,
} from 'solid-js';

const HOST_MISSED_AFTER_MS = 2_000;
const GUEST_MISSED_AFTER_MS = 5_000;

export function useConfirmedHostAbsence(
  absent: Accessor<boolean>,
  afterMs = HOST_MISSED_AFTER_MS
): Accessor<boolean> {
  const timers = useTimers();
  const [confirmed, setConfirmed] = createSignal(() => {
    absent();
    return false;
  });
  createEffect(absent, (isAbsent) => {
    if (!isAbsent) return;
    const timer = timers.setTimeout(() => setConfirmed(true), afterMs);
    return () => timers.clearTimeout(timer);
  });
  return confirmed;
}

export function useConfirmedAbsences(
  absent: Accessor<readonly string[]>,
  hostId: Accessor<string | null>
): Accessor<readonly string[]> {
  const waiting = mapArray(absent, (id) => {
    const missed = useConfirmedHostAbsence(
      () => true,
      id === untrack(hostId) ? HOST_MISSED_AFTER_MS : GUEST_MISSED_AFTER_MS
    );
    return () => (missed() ? [id] : []);
  });
  return createMemo(() => waiting().flatMap((missed) => missed()));
}
