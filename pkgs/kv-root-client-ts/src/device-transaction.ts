// @io-wall-ok platform
import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';

function createWriteQueue() {
  const pending = new Map<Keyword, Promise<void>>();

  return function enqueue<T>(key: Keyword, edit: () => Promise<T>): Promise<T> {
    const previous = pending.get(key) ?? Promise.resolve();
    const work = previous.then(edit);
    const release = () => {
      if (pending.get(key) !== tail) return;
      pending.delete(key);
    };
    const tail = work.then(release, release);
    pending.set(key, tail);
    return work;
  };
}
const inProcess = createWriteQueue();

function locksOf(
  nav: { readonly locks?: LockManager | undefined } | undefined
): LockManager | undefined {
  return nav?.locks;
}

export function deviceTransaction<T>(
  kv: Kv,
  key: Keyword,
  edit: (tx: Kv) => Promise<T>
): Promise<T> {
  return new Promise<T>((resolve) => {
    const run = () => kv.tx(edit);
    const locks = locksOf(globalThis.navigator);
    if (locks !== undefined) {
      resolve(locks.request(`device:${key}`, run));
      return;
    }
    resolve(inProcess(key, run));
  });
}
