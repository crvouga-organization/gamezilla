// @io-wall-ok timers

const WARM_FALLBACK_MS = 500;

export function whenIdle(warm: () => void): void {
  const idle = globalThis.requestIdleCallback;
  if (typeof idle === 'function') idle(warm, { timeout: 2000 });
  else globalThis.setTimeout(warm, WARM_FALLBACK_MS);
}
