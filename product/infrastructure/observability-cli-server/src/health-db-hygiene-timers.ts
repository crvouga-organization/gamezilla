// @io-wall-ok timers

import type { Timers } from '@platform/clock-shared/types';

export const healthDbHygieneTimers: Pick<Timers, 'setTimeout'> = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
};
