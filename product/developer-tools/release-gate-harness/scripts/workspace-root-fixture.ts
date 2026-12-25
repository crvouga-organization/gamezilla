// @io-wall-ok filesystem
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspaceGlobs } from '@platform/workspace-cli-harness/workspace-globs';
import { REPO_ROOT } from './spec-constants';

export function writeWorkspaceRoot(
  root: string,
  packages: readonly string[] = []
): void {
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: workspaceGlobs(REPO_ROOT) })
  );
  for (const dir of packages) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'package.json'), '{}');
  }
}
