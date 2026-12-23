// @io-wall-ok clock timers
const heard: string[] = [];

export function hear(what: string): void {
  heard.push(what);
}

export function takeHeard(): readonly string[] {
  return heard.splice(0);
}

export function nameOf(error: unknown): string {
  return error instanceof Error || error instanceof DOMException
    ? error.name
    : String(error);
}

export function attempt<T>(work: () => T): T | string {
  try {
    return work();
  } catch (error: unknown) {
    return nameOf(error);
  }
}

async function orderOfTurns(): Promise<readonly string[]> {
  const order: string[] = [];
  await new Promise<void>((resolve) => {
    setTimeout(() => order.push('timer 5'), 5);
    setTimeout(() => {
      order.push('timer 0');
      queueMicrotask(() => order.push('microtask of timer 0'));
    }, 0);
    setTimeout(() => order.push('second timer 0'), 0);
    setTimeout(() => order.push('negative timer'), -5);
    const stopped = setTimeout(() => order.push('stopped timer'), 0);
    clearTimeout(stopped);
    queueMicrotask(() => order.push('microtask'));
    order.push('now');
    setTimeout(resolve, 30);
  });
  return order;
}

async function timeOf(waits: number, ms: number): Promise<number> {
  const before = performance.now();
  for (let turn = 0; turn < waits; turn += 1)
    await new Promise((resolve) => setTimeout(resolve, ms));
  return performance.now() - before;
}

export const TIMING_STEPS = {
  orderOfTurns,
  remind: (ms: number) => void setTimeout(() => hear('reminded'), ms),
  paceOfNestedTimers: async () =>
    (await timeOf(12, 0)) >= 20 ? 'held back' : 'at once',
  paceOfTimers: async () => {
    await timeOf(1, 10);
    return (await timeOf(2, 10)) > 1_500 ? 'once a second' : 'at once';
  },
} as const;
