import { webTabLocks } from '@pkgs/browser-client-ts/web-tab-locks';
import type { TabLocks } from '@pkgs/browser-root-shared-ts/tab-locks';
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

export async function deviceTransaction<T>(
  kv: Kv,
  key: Keyword,
  edit: (tx: Kv) => Promise<T>,
  locks: TabLocks | null = webTabLocks()
): Promise<T> {
  const run = () => kv.tx(edit);
  return locks === null
    ? inProcess(key, run)
    : locks.hold(`device:${key}`, {}, run);
}
