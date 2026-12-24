// @io-wall-ok filesystem process

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { compareText } from '@product/competitive-intelligence-shared/ordering';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { canonicalJson } from './canonical-json';

type RepositoryFile = { readonly path: string; readonly bytes: number };

export function writeAtomically(
  path: string,
  content: string | Uint8Array
): boolean {
  const bytes = Buffer.from(content);
  if (existsSync(path) && readFileSync(path).equals(bytes)) return false;
  mkdirSync(dirname(path), { recursive: true });
  const staged = `${path}.${String(process.pid)}.partial`;
  writeFileSync(staged, bytes);
  renameReplacing(staged, path);
  return true;
}

export function writeJson(path: string, value: unknown): boolean {
  return writeAtomically(path, canonicalJson(value));
}

export function filesIn(folder: string): RepositoryFile[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((name) => ({ path: name, stat: statSync(join(folder, name)) }))
    .filter((entry) => entry.stat.isFile())
    .map((entry) => ({ path: entry.path, bytes: entry.stat.size }))
    .sort((a, b) => compareText(a.path, b.path));
}

export function readText(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function removeFile(path: string): void {
  rmSync(path, { force: true });
}
