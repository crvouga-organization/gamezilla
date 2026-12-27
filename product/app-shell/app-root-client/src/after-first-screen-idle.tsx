import type { Timers } from '@platform/clock-shared/types';
import { AfterReveal } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';
import { behindNextPaint, yieldForPrewarm } from './turn-gap';

type PaintFrame = Parameters<typeof behindNextPaint>[1];

const FIRST_SCREEN_IDLE_MS = 5_500;
const FIRST_SCREEN_SETTLE_MS = 250;

/**
 * Starts what costs the network or the server for someone who may leave at
 * once, such as the full app and the account it creates: at the first
 * interaction, or after a short pause when nobody touches the screen.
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

/**
 * Starts work that stays on this device, such as opening the local database,
 * soon after the first screen has been shown, so the first tap does not wait
 * for it. A tap that comes sooner is painted before the work starts.
 */
export function AfterFirstScreenShown(props: {
  readonly timers: Timers;
  readonly frame: PaintFrame;
  readonly onDue: () => void;
}): JSX.Element {
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  return (
    <AfterReveal
      timers={props.timers}
      delayMs={FIRST_SCREEN_SETTLE_MS}
      immediateEvent="app:prefetch-now"
      onDue={() => {
        void behindNextPaint(props.timers, props.frame).then(() => {
          if (!disposed) props.onDue();
        });
      }}
    />
  );
}

export function preloadAfterTap(args: {
  readonly timers: Timers;
  readonly frame: PaintFrame;
  readonly preload: () => void;
}): () => void {
  const lifetime = new AbortController();
  void behindNextPaint(args.timers, args.frame)
    .then(() => yieldForPrewarm(lifetime.signal))
    .then(() => {
      if (!lifetime.signal.aborted) args.preload();
    });
  return () => lifetime.abort();
}
