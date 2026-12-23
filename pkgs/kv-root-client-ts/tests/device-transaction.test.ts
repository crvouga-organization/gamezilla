import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { deviceTransaction } from '../src/device-transaction';

const lines = asKeyword('game.analysis/notebook');
const marks = asKeyword('game.archive/bookmarks');
const original = Object.getOwnPropertyDescriptor(navigator, 'locks');

function install(locks: Pick<LockManager, 'request'> | undefined) {
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: locks,
  });
}

afterEach(() => {
  if (original) Object.defineProperty(navigator, 'locks', original);
  else Reflect.deleteProperty(navigator, 'locks');
});

function browserLocks() {
  const requested: string[] = [];
  const queues = new Map<string, KvImplInMemory>();
  function request<T>(
    name: string,
    second: LockOptions | LockGrantedCallback<T>,
    third?: LockGrantedCallback<T>
  ) {
    const granted = typeof second === 'function' ? second : third;
    if (!granted) throw new Error('Expected a lock callback');
    if (typeof second !== 'function')
      expect(second.mode ?? 'exclusive').toBe('exclusive');
    requested.push(name);
    const queue = queues.get(name) ?? new KvImplInMemory();
    queues.set(name, queue);
    return queue.tx(() =>
      Promise.resolve(granted({ name, mode: 'exclusive' }))
    );
  }
  return { request, requested };
}

for (const mode of ['Web Locks', 'in-process fallback']) {
  test(
    mode +
      ' serializes matching keys across handles while unrelated edits proceed',
    async () => {
      const locks = browserLocks();
      install(mode === 'Web Locks' ? locks : undefined);
      const first = new KvImplInMemory();
      const second = new KvImplInMemory();
      const started = Promise.withResolvers<undefined>();
      const resume = Promise.withResolvers<undefined>();
      const order: string[] = [];
      const hold = deviceTransaction(first, lines, async (tx) => {
        started.resolve(undefined);
        await resume.promise;
        await tx.put(lines, { [lines]: ['saved'] });
        order.push('saved');
        return 17;
      });
      await started.promise;
      const next = deviceTransaction(second, lines, () => {
        order.push('next');
        return Promise.resolve(23);
      });
      try {
        await deviceTransaction(new KvImplInMemory(), marks, () => {
          order.push('independent');
          return Promise.resolve();
        });
        expect(order).toEqual(['independent']);
      } finally {
        resume.resolve(undefined);
      }
      expect(await Promise.all([hold, next])).toEqual([17, 23]);
      expect(order).toEqual(['independent', 'saved', 'next']);
      expect(await first.get(lines)).toEqual({ [lines]: ['saved'] });
      expect(locks.requested).toEqual(
        mode === 'Web Locks'
          ? [
              `device:${String(lines)}`,
              `device:${String(lines)}`,
              `device:${String(marks)}`,
            ]
          : []
      );
    }
  );

  test(
    mode + ' propagates a failed edit once and releases the next writer',
    async () => {
      install(mode === 'Web Locks' ? browserLocks() : undefined);
      let attempts = 0;
      const first = deviceTransaction(new KvImplInMemory(), lines, () => {
        attempts++;
        return Promise.reject(new Error('edit failed'));
      });
      const next = deviceTransaction(new KvImplInMemory(), lines, () =>
        Promise.resolve('recovered')
      );
      await expect(first).rejects.toThrow('edit failed');
      expect(await next).toBe('recovered');
      expect(attempts).toBe(1);
    }
  );
}

test('a rejected browser lock never runs a write outside the lock', async () => {
  const kv = new KvImplInMemory();
  install({ request: () => Promise.reject(new Error('lock denied')) });
  await expect(
    deviceTransaction(kv, lines, (tx) =>
      tx.put(lines, { [lines]: ['unexpected'] })
    )
  ).rejects.toThrow('lock denied');
  expect(await kv.get(lines)).toBeNull();
  install(browserLocks());
  await deviceTransaction(kv, lines, (tx) =>
    tx.put(lines, { [lines]: ['retry'] })
  );
  expect(await kv.get(lines)).toEqual({ [lines]: ['retry'] });
});
