// @io-wall-ok timers

import type { Timers } from '@pkgs/clock-shared-ts/types';

export const healthDbHygieneTimers: Pick<Timers, 'setTimeout'> = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
};
