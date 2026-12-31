// @io-wall-ok clock timers
export const scriptClock = {
  now: (): number => Date.now(),
  timeout: (ms: number) => AbortSignal.timeout(ms),
};
