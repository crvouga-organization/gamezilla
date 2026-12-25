import type { Timers } from '@platform/clock-shared/types';

export type DeviceTimers = {
  readonly watched: (device: string, timers: Timers) => Timers;
  readonly running: (device: string) => number;
  readonly devices: () => readonly string[];
};

export function createDeviceTimers(): DeviceTimers {
  const running = new Map<string, Set<unknown>>();
  return {
    watched: (device, timers) => {
      const live = running.get(device) ?? new Set<unknown>();
      running.set(device, live);
      return {
        setTimeout: (fn, ms) => {
          const slot: { handle?: unknown } = {};
          slot.handle = timers.setTimeout(() => {
            live.delete(slot.handle);
            fn();
          }, ms);
          live.add(slot.handle);
          return slot.handle;
        },
        clearTimeout: (handle) => {
          live.delete(handle);
          timers.clearTimeout(handle);
        },
        setInterval: (fn, ms) => {
          const handle = timers.setInterval(fn, ms);
          live.add(handle);
          return handle;
        },
        clearInterval: (handle) => {
          live.delete(handle);
          timers.clearInterval(handle);
        },
      };
    },
    running: (device) => running.get(device)?.size ?? 0,
    devices: () => [...running.keys()],
  };
}
