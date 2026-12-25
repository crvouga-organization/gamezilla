// @io-wall-ok storage
import { webCacheStorage } from './web-cache-storage';
import { webServiceWorkers } from './web-service-workers';

export async function clearWebClientPersistentState(): Promise<void> {
  if (typeof window === 'undefined') {
    return;
  }

  const workers = webServiceWorkers();
  if (workers !== null) {
    const regs = await workers.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  }

  const caches = webCacheStorage();
  if (caches !== null) {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }

  if (typeof indexedDB === 'undefined') {
    return;
  }

  if (typeof indexedDB.databases === 'function') {
    const dbs = await indexedDB.databases();
    await Promise.all(
      dbs.map(
        (d) =>
          new Promise<void>((resolve, reject) => {
            if (d.name === undefined || d.name === '') {
              resolve();
              return;
            }
            const req = indexedDB.deleteDatabase(d.name);
            req.onsuccess = () => {
              resolve();
            };
            req.onerror = () => {
              reject(req.error ?? new Error('IndexedDB deleteDatabase failed'));
            };
            req.onblocked = () => {
              resolve();
            };
          })
      )
    );
  }
}
