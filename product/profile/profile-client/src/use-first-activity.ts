import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { type Accessor, createSignal } from 'solid-js';

const FIRST_ACTIVITY_MS = 3000;

/**
 * Everyone's own activity starts with the day they joined. An empty answer
 * therefore means the server has not heard of this new account yet, so for a
 * moment the list is still on its way.
 */
export function useFirstActivity(
  emptyOwnFeed: Accessor<boolean>
): Accessor<boolean> {
  const timers = useTimers();
  const [waited, setWaited] = createSignal(false);
  createSteadyEffect(emptyOwnFeed, (empty) => {
    if (!empty) return;
    const timer = timers.setTimeout(() => setWaited(true), FIRST_ACTIVITY_MS);
    return () => timers.clearTimeout(timer);
  });
  return () => emptyOwnFeed() && !waited();
}
