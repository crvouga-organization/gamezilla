import type { Timers } from '@platform/clock-shared/types';

export const TELEMETRY_FLUSH_WINDOW_MS = 10_000;

type WaitUntil = (promise: Promise<unknown>) => void;

export function createCoalescedFlush(args: {
  readonly forceFlush: () => Promise<void>;
  readonly now: () => number;
  readonly timers: Pick<Timers, 'setTimeout'>;
}): (waitUntil: WaitUntil) => void {
  let dueAt: number | undefined;
  return (waitUntil) => {
    const now = args.now();
    const abandoned =
      dueAt !== undefined && now > dueAt + TELEMETRY_FLUSH_WINDOW_MS;
    if (dueAt !== undefined && !abandoned) return;
    const mine = now + TELEMETRY_FLUSH_WINDOW_MS;
    dueAt = mine;
    waitUntil(
      new Promise<void>((resolve) => {
        args.timers.setTimeout(resolve, TELEMETRY_FLUSH_WINDOW_MS);
      }).then(() => {
        if (dueAt === mine) dueAt = undefined;
        return args.forceFlush();
      })
    );
  };
}
