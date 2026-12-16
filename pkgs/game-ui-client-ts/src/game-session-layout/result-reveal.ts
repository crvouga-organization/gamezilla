import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';

const FINAL_POSITION_MS = 1250;

export function useResultReveal(
  finished: Accessor<boolean>,
  skip?: Accessor<boolean>
): Accessor<boolean> {
  const timers = useOptionalTimers();
  const [ready, setReady] = createSignal(untrack(finished));
  createEffect(finished, (done, previous) => {
    if (!done || previous === undefined || !timers || skip?.()) {
      setReady(done);
      return;
    }
    const timer = timers.setTimeout(() => setReady(true), FINAL_POSITION_MS);
    return () => timers.clearTimeout(timer);
  });
  return () => finished() && ready();
}
