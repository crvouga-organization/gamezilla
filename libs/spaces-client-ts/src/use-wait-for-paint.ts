import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import { onCleanup } from 'solid-js';

export function useWaitForPaint(): () => Promise<boolean> {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const waiting = new Set<() => void>();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    for (const cancel of waiting) cancel();
    waiting.clear();
  });
  return () => {
    if (!frame?.synchronizedWithPaint || timers === undefined)
      return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const stop = afterPaint(frame, timers, () => {
        waiting.delete(cancel);
        resolve(!disposed);
      });
      const cancel = () => {
        stop();
        resolve(false);
      };
      waiting.add(cancel);
    });
  };
}
