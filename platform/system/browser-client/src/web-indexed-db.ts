// @io-wall-ok storage
import { maybeMissing } from './maybe-missing';

export function webIndexedDb(): IDBFactory | null {
  try {
    return maybeMissing(globalThis.indexedDB) ?? null;
  } catch {
    return null;
  }
}
