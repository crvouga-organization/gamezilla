import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import type { Keyword } from '@platform/keyword-shared/keyword';
import type { Kv } from '@platform/kv-shared/interface';

function createWriteQueue() {
  const pending = new Map<string, Promise<void>>();

  return function enqueue<T>(key: string, edit: () => Promise<T>): Promise<T> {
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

export async function deviceTurn<T>(
  name: string,
  work: () => Promise<T>,
  locks: TabLocks | null = webTabLocks()
): Promise<T> {
  return locks === null ? inProcess(name, work) : locks.hold(name, {}, work);
}

export function deviceTransaction<T>(
  kv: Kv,
  key: Keyword,
  edit: (tx: Kv) => Promise<T>,
  locks: TabLocks | null = webTabLocks()
): Promise<T> {
  return deviceTurn(`device:${key}`, () => kv.tx(edit), locks);
}
