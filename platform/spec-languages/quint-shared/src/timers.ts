// @io-wall-ok clock timers
import { MAX_TIMER_MS } from './replay-budget';

export function wallStopwatch(): () => number {
  const start = performance.now();
  return () => Math.round(performance.now() - start);
}

export function wallDeadline(ms: number, onExpire: () => void): () => void {
  if (ms === Number.POSITIVE_INFINITY) return () => {};
  const timer = setTimeout(onExpire, Math.min(ms, MAX_TIMER_MS));
  return () => clearTimeout(timer);
}
