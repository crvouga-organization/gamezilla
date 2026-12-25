// @io-wall-ok filesystem process
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import type { TofuPaths } from '@product/infra-shared/tofu-command';
import { varsDir } from '@product/infra-shared/tofu-command';
import { resolvedVarFiles } from '@product/infra-shared/tofu-var-files';

export function writeResolvedVarFiles(paths: TofuPaths): void {
  for (const [file, text] of resolvedVarFiles()) {
    const path = join(varsDir(paths), file);
    mkdirSync(dirname(path), { recursive: true });
    const partial = `${path}.${String(process.pid)}.partial`;
    writeFileSync(partial, text);
    renameReplacing(partial, path);
  }
}
