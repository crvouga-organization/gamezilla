// @io-wall-ok storage
import { maybeMissing } from './maybe-missing';

export function webCacheStorage(): CacheStorage | null {
  try {
    const caches = maybeMissing(globalThis.caches);
    return typeof caches?.open === 'function' ? caches : null;
  } catch {
    return null;
  }
}
