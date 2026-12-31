// @io-wall-ok random

import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { ClientEnv } from '@product/app-env-client/client-env';

export const wallCreateId = (): string => crypto.randomUUID();

export const browserRuntime = {
  clock: wallClock,
  timers: wallTimers,
  createId: wallCreateId,
  random: () => Math.random(),
} as const satisfies Pick<
  ClientEnv,
  'clock' | 'timers' | 'createId' | 'random'
>;

export function mintWallSeed(): bigint {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let n = 0n;
  for (const b of bytes) {
    n = (n << 8n) | BigInt(b);
  }
  return n === 0n ? 1n : n;
}
