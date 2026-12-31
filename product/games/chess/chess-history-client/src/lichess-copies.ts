import { assert } from '@platform/assert-shared/singleton';
import { webIndexedDb } from '@platform/browser-client/web-indexed-db';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import {
  type ImportPorts,
  type ImportResult,
  isCopy,
  type LocalGame,
} from './lichess-import';

const STORE = 'games';
const NAME = 'chess-lichess-copies';
export const PAGE_SIZE = 20;

export type Copies = Pick<ImportPorts, 'save' | 'cooldown' | 'waitUntil'> & {
  page: (offset: number) => Promise<{ games: LocalGame[]; total: number }>;
  clear: () => Promise<void>;
  close: () => void;
};

function committed(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Copy failed'));
  });
}

async function page(db: IDBDatabase, offset: number) {
  assert.nonNegativeInteger(
    offset,
    'History pages start at a nonnegative offset'
  );
  const tx = db.transaction(STORE);
  const store = tx.objectStore(STORE);
  const total = store.count();
  const request = store.index('date').openCursor(null, 'prev');
  const games: LocalGame[] = [];
  let skip = offset;
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    if (skip) {
      cursor.advance(skip);
      skip = 0;
      return;
    }
    const value: unknown = cursor.value;
    if (!isCopy(value)) return tx.abort();
    games.push(value);
    if (games.length < PAGE_SIZE) cursor.continue();
  };
  await committed(tx);
  return { games, total: total.result };
}

function copies(db: IDBDatabase): Copies {
  db.onversionchange = () => db.close();
  return {
    page: (offset) => page(db, offset),
    async save(game) {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const found = store.getKey(game.id);
      found.onsuccess = () => {
        if (found.result === undefined) store.add(game);
      };
      await committed(tx);
      return found.result === undefined;
    },
    async cooldown() {
      const tx = db.transaction('limits');
      const read = tx.objectStore('limits').get('until');
      await committed(tx);
      const time: unknown = read.result;
      return typeof time === 'number' ? time : 0;
    },
    async waitUntil(time) {
      const tx = db.transaction('limits', 'readwrite');
      tx.objectStore('limits').put(time, 'until');
      await committed(tx);
    },
    async clear() {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      await committed(tx);
    },
    close: () => db.close(),
  };
}

export function openCopies(name = NAME): Promise<Copies> {
  return new Promise((resolve, reject) => {
    const factory = webIndexedDb();
    if (!factory) throw new Error('Device storage unavailable');
    const request = factory.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(STORE, { keyPath: 'id' }).createIndex(
        'date',
        'createdAt'
      );
      db.createObjectStore('limits');
    };
    request.onsuccess = () => resolve(copies(request.result));
    request.onerror = () => reject(request.error);
  });
}

export async function oneExport(
  work: () => Promise<ImportResult>
): Promise<ImportResult> {
  const locks = webTabLocks();
  const busy: ImportResult = {
    outcome: 'busy',
    added: 0,
    duplicates: 0,
    unsupported: 0,
    invalid: 0,
  };
  if (locks)
    return locks.hold(NAME, { ifAvailable: true }, (mine) =>
      mine ? work() : busy
    );
  return work();
}
