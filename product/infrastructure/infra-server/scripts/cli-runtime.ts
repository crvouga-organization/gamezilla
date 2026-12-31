// @io-wall-ok process clock timers
import { setTimeout as delay } from 'node:timers/promises';

export const releaseTime = {
  now: () => Date.now(),
  sleep: (ms: number) => delay(ms),
  timeout: (ms: number) => AbortSignal.timeout(ms),
};
export function writeLine(text: string): void {
  process.stdout.write(`${text}\n`);
}
