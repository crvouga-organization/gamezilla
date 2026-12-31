import type { Timers } from '@platform/clock-shared/types';

export type Life = { isOver: boolean };

export const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

export async function whileAlive<T>(
  life: Life,
  work: () => Promise<T>
): Promise<T> {
  if (life.isOver) return never();
  const [outcome] = await Promise.allSettled([work()]);
  if (life.isOver) return never();
  if (outcome.status === 'rejected') throw outcome.reason;
  return outcome.value;
}

export function timersOf(life: Life, timers: Timers): Timers {
  const unlessOver = (task: () => void) => () => {
    if (!life.isOver) task();
  };
  return {
    setTimeout: (task, ms) => timers.setTimeout(unlessOver(task), ms),
    clearTimeout: (handle) => timers.clearTimeout(handle),
    setInterval: (task, ms) => timers.setInterval(unlessOver(task), ms),
    clearInterval: (handle) => timers.clearInterval(handle),
  };
}
