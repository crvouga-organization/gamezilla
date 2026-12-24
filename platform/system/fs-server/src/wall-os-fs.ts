// @io-wall-ok filesystem
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import type { OsFs } from '@platform/os-shared/os-fs';
import { removeTree } from './remove-tree.ts';

export function readUtf8IfPresent(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function wallOsFs(): OsFs {
  return {
    pathExists: existsSync,
    mkdirpSync: (absolutePath) => {
      mkdirSync(absolutePath, { recursive: true });
    },
    chmodSync,
    readdirSync: (absolutePath) => readdirSync(absolutePath),
    rmrfSync: (absolutePath) => {
      removeTree(absolutePath);
    },
  };
}
