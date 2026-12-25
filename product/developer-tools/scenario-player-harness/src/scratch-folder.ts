// @io-wall-ok filesystem process
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';

export async function withScratchFolder<T>(
  body: (folder: string) => Promise<T>
): Promise<T> {
  const folder = mkdtempSync(join(tmpdir(), 'scenarios-'));
  try {
    return await body(folder);
  } finally {
    removeTree(folder, { whenLocked: 'leave' });
  }
}
