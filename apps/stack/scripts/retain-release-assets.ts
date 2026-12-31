// @io-wall-ok filesystem process environment

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { retainedAssetStore } from '../src/retained-asset-store';
import { archiveKey, retainedAssetKey } from '../src/retained-assets';

const UPLOAD_CONCURRENCY = 32;
export const RELEASE_STORE_ATTEMPTS = 5;

export async function retainReleaseAssets(
  dist: string,
  store: Pick<ObjectStore, 'head' | 'put'>,
  nowMs: number,
  supported?: Pick<ObjectStore, 'put' | 'head'>
): Promise<void> {
  const directory = join(dist, 'assets');
  const files = await readdir(directory, { withFileTypes: true });
  const names = files.map((file) => {
    const key = retainedAssetKey(`/assets/${file.name}`);
    if (!file.isFile() || key === null)
      throw new Error(`Release asset is not a versioned file: ${file.name}`);
    return key;
  });
  const pending = names.values();
  let failed = false;
  async function archive(): Promise<void> {
    try {
      for (const key of pending) {
        if (failed) return;
        const copy = archiveKey(key, nowMs);
        const [archived, pinned] = await Promise.all([
          store.head(copy),
          supported?.head(key),
        ]);
        if (archived && (!supported || pinned)) continue;
        const file = Bun.file(join(directory, key));
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (supported && !pinned)
          await supported.put(key, bytes, file.type, null);
        if (!archived) await store.put(copy, bytes, file.type, null);
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  }
  const workers = Math.min(names.length, UPLOAD_CONCURRENCY);
  const results = await Promise.allSettled(
    Array.from({ length: workers }, archive)
  );
  for (const result of results)
    if (result.status === 'rejected') throw result.reason;
}

if (import.meta.main) {
  const dist = process.argv[2];
  if (!dist) throw new Error('Missing release dist directory');
  const store = await retainedAssetStore(
    process.env,
    createGlobalHttpClient(),
    RELEASE_STORE_ATTEMPTS
  );
  const supported = await retainedAssetStore(
    process.env,
    createGlobalHttpClient(),
    RELEASE_STORE_ATTEMPTS,
    'supported-assets'
  );
  if (!store || !supported)
    throw new Error('Release asset storage requires S3 credentials');
  const { wallClock } = await import('@platform/clock-shared/wall');
  await retainReleaseAssets(dist, store, wallClock.now(), supported);
}
