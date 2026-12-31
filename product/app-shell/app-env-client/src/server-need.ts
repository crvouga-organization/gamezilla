import { createSteadyEffect } from '@platform/clock-client/steady';
import { type Accessor, createSignal, onCleanup } from 'solid-js';
import { useOptionalClientEnv } from './client-env-context';

const whileShown = (): boolean => true;

export function useServerNeed(
  reason: string,
  isNeeded: Accessor<boolean> = whileShown
): void {
  const demand = useOptionalClientEnv()?.serverDemand;
  createSteadyEffect(isNeeded, (needed) => {
    if (needed) demand?.need(reason);
  });
}

export function useServerIsNeeded(): Accessor<boolean> {
  const demand = useOptionalClientEnv()?.serverDemand;
  if (demand === undefined || demand.isNeeded()) return () => true;
  const [needed, setNeeded] = createSignal(false);
  onCleanup(demand.onNeeded(() => setNeeded(true)));
  return needed;
}
