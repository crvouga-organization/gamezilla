import type { Timers } from '@platform/clock-shared/types';
import { AfterReveal } from '@platform/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';

const FIRST_SCREEN_IDLE_MS = 5_500;

/**
 * Starts what a first visit cannot do without, its account and its database,
 * once the first screen has been shown: at the first interaction, or after a
 * short pause when nobody touches the screen.
 */
export function AfterFirstScreenIdle(props: {
  readonly timers: Timers;
  readonly onDue: () => void;
}): JSX.Element {
  return (
    <AfterReveal
      timers={props.timers}
      delayMs={FIRST_SCREEN_IDLE_MS}
      immediateEvent="app:prefetch-now"
      onDue={() => props.onDue()}
    />
  );
}
