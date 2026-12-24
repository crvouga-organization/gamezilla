// @io-wall-ok timers
import type { ClientEnv } from '@product/app-env-client/client-env';
import { createInMemoryClientPorts } from '@product/app-root-client/in-memory-client-ports';

export function harnessFramePort(
  clock: ClientEnv['clock'],
  timers: ClientEnv['timers']
): ClientEnv['frame'] {
  if (
    typeof globalThis.requestAnimationFrame === 'function' &&
    typeof globalThis.cancelAnimationFrame === 'function'
  ) {
    return {
      request: (cb) => globalThis.requestAnimationFrame(cb),
      cancel: (handle) => globalThis.cancelAnimationFrame(handle),
    };
  }
  return createInMemoryClientPorts({ clock, timers }).frame;
}
