// @io-wall-ok filesystem process clock
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

export function clearAbandonedPublishes(store: string) {
  for (const entry of readdirSync(store, { withFileTypes: true })) {
    const pid = /^\.pending-([1-9]\d{0,8})-[a-zA-Z0-9]{6}$/.exec(
      entry.name
    )?.[1];
    if (!pid || !entry.isDirectory()) continue;
    const path = join(store, entry.name);
    if (Date.now() - lstatSync(path).mtimeMs < 86_400_000) continue;
    try {
      process.kill(Number(pid), 0);
    } catch (error) {
      if (
        !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
      )
        continue;
      if (
        readdirSync(path, { withFileTypes: true }).every(
          (file) =>
            file.isFile() &&
            /^[a-f0-9]+(?:-meta\.json|\.tar\.zst)$/.test(file.name)
        )
      )
        removeTree(path, { whenLocked: 'leave' });
    }
  }
}
