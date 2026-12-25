import { useTimers } from '@platform/clock-client/solid';
import { type Accessor, createEffect, createSignal } from 'solid-js';

export function useConfirmedHostAbsence(
  absent: Accessor<boolean>
): Accessor<boolean> {
  const timers = useTimers();
  const [confirmed, setConfirmed] = createSignal(() => {
    absent();
    return false;
  });
  createEffect(absent, (isAbsent) => {
    if (!isAbsent) return;
    const timer = timers.setTimeout(() => setConfirmed(true), 2_000);
    return () => timers.clearTimeout(timer);
  });
  return confirmed;
}
