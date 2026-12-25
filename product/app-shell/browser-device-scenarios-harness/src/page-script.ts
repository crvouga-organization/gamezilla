import { createSyncLeasePort } from '@libs/app-root-shared-ts/sync-owner-lock';
import { webBrowserPorts } from '@pkgs/browser-client-ts/web-browser-ports';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { deviceTransaction } from '@pkgs/kv-root-client-ts/device-transaction';
import { KvImplWebNamespaced } from '@pkgs/kv-web-client-ts/impl-kv-web-namespaced';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { createNamespacedWebSecureStorage } from '@pkgs/secure-storage-web-client-ts/impl-web';

const NOTES = asKeyword('device/notes');
const LIST = asKeyword('notes/list');
const PERSON = 'person';
const NAMESPACE = 'app';

export const NOTES_KEY = `${NAMESPACE}.${NOTES}`;
export const PERSON_KEY = `${NAMESPACE}.${PERSON}`;

export function notesIn(record: unknown): readonly unknown[] {
  if (typeof record !== 'object' || record === null) return [];
  const list: unknown = Reflect.get(record, LIST);
  return Array.isArray(list) ? list : [];
}

export function startPage(timers: Timers) {
  const ports = webBrowserPorts();
  const kv = new KvImplWebNamespaced(NAMESPACE, ports.deviceArea);
  const people = createSecureStorageStore(
    createNamespacedWebSecureStorage(NAMESPACE, ports)
  );
  const sync = { uploads: false };
  void createSyncLeasePort({ ...ports, timers })
    .acquire(NAMESPACE)
    .then(({ isOwner, handedOver }) => {
      sync.uploads = isOwner;
      return handedOver?.then(() => {
        sync.uploads = true;
      });
    });
  void people.hydrate(PERSON).catch(() => undefined);
  return {
    addNote: (note: number, pause: () => Promise<void>) =>
      deviceTransaction(
        kv,
        NOTES,
        async (tx) => {
          const notes = notesIn(await tx.get(NOTES));
          await pause();
          await tx.put(NOTES, { [LIST]: [...notes, note] });
        },
        ports.locks
      ),
    signIn: (person: string | null) => people.write(PERSON, person),
    person: () => people.peekValue(PERSON),
    uploads: () => sync.uploads,
  };
}

export type DevicePage = ReturnType<typeof startPage>;
