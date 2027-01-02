// @io-wall-ok timers

const WARM_FALLBACK_MS = 500;

/**
 * Runs `warm` once the browser is idle after the opening screen, so a part
 * nobody needs for first paint arrives before anyone reaches for it.
 */
export function whenIdle(warm: () => void): void {
  const idle = globalThis.requestIdleCallback;
  if (typeof idle === 'function') idle(warm, { timeout: 2000 });
  else globalThis.setTimeout(warm, WARM_FALLBACK_MS);
}
