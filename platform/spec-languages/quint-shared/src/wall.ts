// @io-wall-ok clock timers
export function wallStopwatch(): () => number {
  const start = performance.now();
  return () => Math.round(performance.now() - start);
}

export function wallDeadline(ms: number, onExpire: () => void): () => void {
  if (ms === Number.POSITIVE_INFINITY) return () => {};
  const timer = setTimeout(onExpire, ms);
  return () => clearTimeout(timer);
}
