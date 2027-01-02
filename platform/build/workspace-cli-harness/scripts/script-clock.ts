// @io-wall-ok clock timers
export const scriptClock = {
  now: (): number => Date.now(),
  sleep: (ms: number): Promise<void> => Bun.sleep(ms),
  timeout: (ms: number) => AbortSignal.timeout(ms),
};
