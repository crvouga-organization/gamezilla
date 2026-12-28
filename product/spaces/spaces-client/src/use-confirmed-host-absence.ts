import { useTimers } from '@platform/clock-client/solid';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

export function useConfirmedHostAbsence(
  absent: Accessor<boolean>
): Accessor<boolean> {
  const timers = useTimers();
  const gone = createMemo(absent);
  const [confirmed, setConfirmed] = createSignal(() => {
    gone();
    return false;
  });
  createEffect(gone, (isAbsent) => {
    if (!isAbsent) return;
    const timer = timers.setTimeout(() => setConfirmed(true), 2_000);
    return () => timers.clearTimeout(timer);
  });
  return confirmed;
}
