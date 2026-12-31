// @io-wall-ok filesystem

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function manifestField(file: string, key: string): unknown {
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof manifest !== 'object' || manifest === null)
    throw new Error(`Invalid manifest: ${file}`);
  return Reflect.get(manifest, key);
}

function findWorkspaceRoot(start: string): string {
  let dir = start;
  for (let level = 0; level <= start.length; level++) {
    const file = join(dir, 'package.json');
    if (existsSync(file) && manifestField(file, 'workspaces') !== undefined)
      return dir;
    const parent = dirname(dir);
    if (dir === parent) break;
    dir = parent;
  }
  throw new Error(`No workspace root above ${start}`);
}

export const WORKSPACE_ROOT = findWorkspaceRoot(import.meta.dirname);
