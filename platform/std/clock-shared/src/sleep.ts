import type { Timers } from './types';

export function sleep(
  ms: number,
  timers: Pick<Timers, 'setTimeout'>
): Promise<void> {
  return new Promise((resolve) => {
    timers.setTimeout(resolve, ms);
  });
}
