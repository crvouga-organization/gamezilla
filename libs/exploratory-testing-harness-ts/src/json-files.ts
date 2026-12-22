// @io-wall-ok filesystem
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';

export function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function readJsonIfPresent(path: string): unknown {
  return existsSync(path) ? readJsonFile(path) : null;
}

export function writeJsonFile(path: string, value: unknown): void {
  const next = `${path}.next`;
  writeFileSync(next, JSON.stringify(value));
  renameReplacing(next, path);
}
