// @io-wall-ok platform
import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';

function createWriteQueue() {
  let activeWrites: Map<Keyword, Promise<void>> | undefined;

  return function enqueue<T>(key: Keyword, edit: () => Promise<T>): Promise<T> {
    const pending = (activeWrites ??= new Map<Keyword, Promise<void>>());
    const previous = pending.get(key) ?? Promise.resolve();
    const work = previous.then(edit);
    const release = () => {
      if (pending.get(key) !== tail) return;
      pending.delete(key);
      if (pending.size === 0) activeWrites = undefined;
    };
    const tail = work.then(release, release);
    pending.set(key, tail);
    return work;
  };
}
const inProcess = createWriteQueue();

export async function deviceTransaction<T>(
  kv: Kv,
  key: Keyword,
  edit: (tx: Kv) => Promise<T>
): Promise<T> {
  const run = () => kv.tx(edit);
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(`gamezilla-device:${key}`, run);
  return inProcess(key, run);
}
