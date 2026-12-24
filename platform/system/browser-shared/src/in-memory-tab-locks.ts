import type { TabLocks } from './tab-locks';

export type InMemoryTabLocks = TabLocks & {
  readonly waiting: (name: string) => number;
};

export function createInMemoryTabLocks(): InMemoryTabLocks {
  const held = new Set<string>();
  const queues = new Map<string, readonly (() => void)[]>();
  const queueOf = (name: string): readonly (() => void)[] =>
    queues.get(name) ?? [];
  const turn = (name: string, signal?: AbortSignal): Promise<void> => {
    if (!held.has(name)) return Promise.resolve();
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    queues.set(name, [...queueOf(name), resolve]);
    signal?.addEventListener('abort', () => {
      queues.set(
        name,
        queueOf(name).filter((other) => other !== resolve)
      );
      reject(signal.reason);
    });
    return promise;
  };
  const passOn = (name: string): void => {
    const [next, ...rest] = queueOf(name);
    queues.set(name, rest);
    if (next === undefined) held.delete(name);
    else next();
  };
  return {
    held: () => Promise.resolve([...held]),
    waiting: (name) => queueOf(name).length,
    hold: async (name, { ifAvailable = false, signal }, work) => {
      signal?.throwIfAborted();
      if (ifAvailable && held.has(name)) return work(false);
      const mine = turn(name, signal);
      held.add(name);
      await mine;
      try {
        return await work(true);
      } finally {
        passOn(name);
      }
    },
  };
}
