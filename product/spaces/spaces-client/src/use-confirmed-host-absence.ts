import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { Accessor } from 'solid-js';

export function useConfirmedHostAbsence(
  absent: Accessor<boolean>
): Accessor<boolean> {
  const timers = useTimers();
  const [confirmed, setConfirmed] = createSteadySignal(absent, () => false);
  createSteadyEffect(absent, (isAbsent) => {
    if (!isAbsent) return;
    const timer = timers.setTimeout(() => setConfirmed(true), 2_000);
    return () => timers.clearTimeout(timer);
  });
  return confirmed;
}
