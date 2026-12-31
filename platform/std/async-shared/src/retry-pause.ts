export type RetryPause = (ms: number) => Promise<void>;
const retryPause: { current: RetryPause | undefined } = { current: undefined };

export function setDeferredRetryPause(pause: RetryPause | undefined): void {
  retryPause.current = pause;
}

export function currentRetryPause(): RetryPause | undefined {
  return retryPause.current;
}

type Reachable = (signal: AbortSignal) => Promise<void>;
const reachable: { current: Reachable | undefined } = { current: undefined };

export function setDeferredReachable(wait: Reachable | undefined): void {
  reachable.current = wait;
}

const FIRST_LATER_PAUSE_MS = 10_000;
const LONGEST_LATER_PAUSE_MS = 300_000;
const LATER_ATTEMPTS = 300;

async function askUntil(
  ask: () => Promise<unknown>,
  pause: RetryPause,
  signal: AbortSignal
): Promise<void> {
  let ms = FIRST_LATER_PAUSE_MS;
  for (let attempt = 0; attempt < LATER_ATTEMPTS; attempt++) {
    await pause(ms);
    if (!signal.aborted) await reachable.current?.(signal);
    if (signal.aborted) return;
    await ask();
    ms = Math.min(ms * 2, LONGEST_LATER_PAUSE_MS);
  }
}

export function askAgainLater(ask: () => Promise<unknown>): () => void {
  const pause = retryPause.current;
  const answered = new AbortController();
  if (pause !== undefined)
    void askUntil(ask, pause, answered.signal).catch(() => undefined);
  return () => answered.abort();
}
