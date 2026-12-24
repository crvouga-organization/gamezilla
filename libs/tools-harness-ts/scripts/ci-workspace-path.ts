// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { repositoryWorkspace } from './workspace-model';

export function isWorkspaceDirectory(path: string): boolean {
  return repositoryWorkspace().matchesDirectory(path);
}

function* ancestors(start: string) {
  let dir = start;
  for (let step = 0; step <= start.length; step++) {
    yield dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

export function ciWorkspaceRoot(start: string): string {
  for (const dir of ancestors(start)) {
    if (existsSync(join(dir, 'bun.lock')) && existsSync(join(dir, 'mise.toml')))
      return dir;
  }
  throw new Error(`No workspace root above ${start}`);
}

export function isProductInfrastructure(path: string): boolean {
  return (
    path.startsWith('libs/infra-') || path.startsWith('product/infrastructure/')
  );
}
