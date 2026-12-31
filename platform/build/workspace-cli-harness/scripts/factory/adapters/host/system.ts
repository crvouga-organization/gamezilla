// @io-wall-ok clock network timers
import type { Clock } from '../../ports/host';

const ANSWER_LIMIT_MS = 300_000;

export const send = (url: string | URL, init: RequestInit): Promise<Response> =>
  fetch(url, { ...init, signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });

export const systemClock: Clock = {
  now: Date.now,
  sleep: (ms) => Bun.sleep(ms),
};
