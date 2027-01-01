// @io-wall-ok filesystem environment

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { retainedAssetKey } from '../src/retained-asset-key';
import { retainedAssetStore } from '../src/retained-asset-store';

const UPLOAD_CONCURRENCY = 32;
export const RELEASE_STORE_ATTEMPTS = 5;

export async function retainReleaseAssets(
  dist: string,
  store: Pick<ObjectStore, 'head' | 'put'>
): Promise<void> {
  const directory = join(dist, 'assets');
  const files = await readdir(directory, { withFileTypes: true });
  const names = files.map((file) => {
    const key = retainedAssetKey(`/assets/${file.name}`);
    if (!file.isFile() || key === null || key.endsWith('.map'))
      throw new Error(`Release asset is not a versioned file: ${file.name}`);
    return key;
  });
  const pending = names.values();
  let failed = false;
  async function archive(): Promise<void> {
    try {
      for (const key of pending) {
        if (failed) return;
        if (await store.head(key)) continue;
        const file = Bun.file(join(directory, key));
        await store.put(key, await file.bytes(), file.type, null);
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

export async function publishReleaseAssets(dist: string) {
  const supported = await retainedAssetStore(
    process.env,
    createGlobalHttpClient(),
    RELEASE_STORE_ATTEMPTS,
    'supported-assets'
  );
  if (!supported)
    throw new Error('Release asset storage requires S3 credentials');
  await retainReleaseAssets(dist, supported);
}
