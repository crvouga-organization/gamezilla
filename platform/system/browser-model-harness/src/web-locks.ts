import type { BrowserThread } from './browser-thread';
import type { Lasts } from './pace';

const GIVE_UP_MS = 50;

type Lock = { readonly name: string };
type Granted = (lock: Lock | null) => unknown;
type LockOptions = {
  readonly mode?: string;
  readonly steal?: boolean;
  readonly ifAvailable?: boolean;
  readonly signal?: AbortSignal;
};
type Wish = LockOptions & { readonly name: string; readonly granted: Granted };
type Waiting = { readonly by: BrowserThread; readonly grant: () => void };

type LockTable = {
  readonly lasts: Lasts;
  readonly holders: Map<string, BrowserThread>;
  readonly queues: Map<string, readonly Waiting[]>;
};

type LockRequests = {
  readonly request: (
    name: string,
    how: LockOptions | Granted,
    granted?: Granted
  ) => Promise<unknown>;
  readonly query: () => Promise<{
    readonly held: readonly Lock[];
    readonly pending: readonly Lock[];
  }>;
};

export type WebLocks = {
  readonly managerFor: (thread: BrowserThread) => LockRequests;
  readonly heldBy: (thread: BrowserThread) => readonly string[];
  readonly isUsedBy: (thread: BrowserThread) => boolean;
};

function grantNext({ holders, queues }: LockTable, name: string): void {
  holders.delete(name);
  const [next, ...others] = queues.get(name) ?? [];
  queues.set(name, others);
  if (next === undefined) return;
  holders.set(name, next.by);
  next.grant();
}

function forget(table: LockTable, thread: BrowserThread): void {
  const { holders, queues } = table;
  for (const [name, queue] of queues)
    queues.set(
      name,
      queue.filter(({ by }) => by !== thread)
    );
  for (const [name, holder] of [...holders])
    if (holder === thread) grantNext(table, name);
}

function waitInLine(
  { queues }: LockTable,
  { name, signal }: Wish,
  waiting: Waiting,
  refuse: (reason: unknown) => void
): void {
  queues.set(name, [...(queues.get(name) ?? []), waiting]);
  signal?.addEventListener('abort', () => {
    const queue = queues.get(name) ?? [];
    if (!queue.includes(waiting)) return;
    queues.set(
      name,
      queue.filter((other) => other !== waiting)
    );
    refuse(signal.reason);
  });
}

function ask(
  table: LockTable,
  thread: BrowserThread,
  wish: Wish
): Promise<unknown> {
  const { holders, lasts } = table;
  const { name, granted, signal } = wish;
  thread.touch();
  if (signal?.aborted === true) return Promise.reject(signal.reason);
  if (wish.mode === 'shared' || wish.steal === true)
    return Promise.reject(
      new Error('the browser model has no shared and no stolen locks')
    );
  const answer = Promise.withResolvers<unknown>();
  const run = (lock: Lock | null): void =>
    thread.later(() => {
      const work = Promise.try(() => granted(lock));
      void work.then(answer.resolve, answer.reject).then(() => {
        if (lock !== null && holders.get(name) === thread)
          grantNext(table, name);
      });
    }, lasts());
  if (!holders.has(name)) {
    holders.set(name, thread);
    run({ name });
  } else if (wish.ifAvailable === true) run(null);
  else {
    const waiting = { by: thread, grant: () => run({ name }) };
    waitInLine(table, wish, waiting, answer.reject);
    const holder = holders.get(name);
    if (holder?.isKept() === true)
      thread.later(() => {
        if (holder.isKept()) holder.end();
      }, GIVE_UP_MS);
  }
  return answer.promise;
}

export function createWebLocks(lasts: Lasts): WebLocks {
  const table: LockTable = { lasts, holders: new Map(), queues: new Map() };
  const { holders, queues } = table;
  const listed = () => ({
    held: [...holders.keys()].map((name) => ({ name })),
    pending: [...queues].flatMap(([name, queue]) =>
      queue.map(() => ({ name }))
    ),
  });
  const heldBy = (thread: BrowserThread): readonly string[] =>
    [...holders].flatMap(([name, holder]) => (holder === thread ? [name] : []));
  return {
    heldBy,
    isUsedBy: (thread) =>
      heldBy(thread).length > 0 ||
      [...queues.values()].some((queue) =>
        queue.some(({ by }) => by === thread)
      ),
    managerFor: (thread) => {
      thread.onEnd(() => forget(table, thread));
      return {
        request: (name, how, granted = () => undefined) =>
          typeof how === 'function'
            ? ask(table, thread, { name, granted: how })
            : ask(table, thread, { ...how, name, granted }),
        query: () =>
          new Promise((resolve) => {
            thread.later(() => resolve(listed()), lasts());
          }),
      };
    },
  };
}
