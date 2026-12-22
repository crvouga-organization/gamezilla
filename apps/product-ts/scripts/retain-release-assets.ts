// @io-wall-ok filesystem
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { archiveKey, retainedAssetKey } from '../src/retained-assets';

const UPLOAD_CONCURRENCY = 32;
export const RELEASE_STORE_ATTEMPTS = 5;

export async function retainReleaseAssets(
  dist: string,
  store: Pick<ObjectStore, 'head' | 'put'>,
  nowMs: number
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
        if (await store.head(copy)) continue;
        const file = Bun.file(join(directory, key));
        await store.put(
          copy,
          new Uint8Array(await file.arrayBuffer()),
          file.type
        );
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
