// @io-wall-ok network timers
import type { Transport } from './factory-inference';

const ANSWER_LIMIT_MS = 300_000;

export const send: Transport = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });

export const wait = (delay: number): Promise<void> => Bun.sleep(delay);
