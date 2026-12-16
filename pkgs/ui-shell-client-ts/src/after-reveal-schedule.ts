import type { Timers } from '@pkgs/clock-shared-ts/types';

export type AfterRevealScheduleOptions = {
  readonly opening: {
    readonly afterReveal: (callback: () => void) => void;
  } | null;
  readonly timers: Timers;
  readonly fn: () => void;
  readonly delayMs: number;
  readonly immediateEvent?: string | undefined;
};

function listenEvent(
  eventName: string,
  handler: () => void,
  options: AddEventListenerOptions
): void {
  if (typeof window !== 'undefined') {
    window.addEventListener(eventName, handler, options);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener(eventName, handler, options);
  }
}

export function scheduleAfterRevealOrInteraction(
  options: AfterRevealScheduleOptions
): () => void {
  let cancelled = false;
  let armed = false;
  let timerId: unknown;
  const interactions = new AbortController();
  const clear = (): void => {
    if (armed) options.timers.clearTimeout(timerId);
    armed = false;
    interactions.abort();
  };
  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true;
    clear();
  };
  const finish = (): void => {
    if (cancelled) return;
    cancelled = true;
    clear();
    options.fn();
  };
  const listenerOpts = {
    capture: true,
    passive: true,
    signal: interactions.signal,
  };
  if (options.immediateEvent !== undefined) {
    listenEvent(options.immediateEvent, finish, listenerOpts);
  }
  const arm = (): void => {
    if (cancelled) return;
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', finish, listenerOpts);
      window.addEventListener('click', finish, listenerOpts);
      window.addEventListener('keydown', finish, listenerOpts);
    }
    timerId = options.timers.setTimeout(finish, options.delayMs);
    armed = true;
  };
  if (options.opening) options.opening.afterReveal(arm);
  else arm();
  return cancel;
}
