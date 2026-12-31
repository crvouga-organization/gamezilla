import { join } from 'node:path';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';

import { waitForFileLock } from './stack-lock';

export async function withSeedRebuildLock<T>(
  cacheDir: string,
  seedKey: string,
  fn: () => Promise<T>
): Promise<T> {
  await wallNodeFs().mkdir(cacheDir, { recursive: true });
  const path = join(cacheDir, `${seedKey}.lock.sqlite`);
  const release = await waitForFileLock(path, {
    waitMs: 30_000,
    retryMs: 50,
    timeout: `seed rebuild lock timed out waiting for ${path}`,
  });
  try {
    return await fn();
  } finally {
    release();
  }
}
