// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import {
  arrayOf,
  isString,
  objectOf,
  parseChecked,
} from '../scripts/checked-shape';

export interface ManualAllowance {
  readonly file: string;
  readonly reason: string;
}

const isAllowances = arrayOf(objectOf({ file: isString, reason: isString }));

export function readAllowances(path: string): readonly ManualAllowance[] {
  if (!existsSync(path)) return [];
  const entries = parseChecked(isAllowances, readFileSync(path, 'utf8'), path);
  for (const { file, reason } of entries) {
    if (file.trim() === '' || reason.trim() === '')
      throw new TypeError(`${path}: every entry needs a file and a reason`);
  }
  return entries;
}

export function allowanceMatcher(
  allowances: readonly ManualAllowance[]
): (oldPath: string) => boolean {
  const literal = new Set(allowances.map(({ file }) => file));
  const globs = [...literal]
    .filter((file) => file.includes('*'))
    .map((file) => new Bun.Glob(file));
  return (path) => literal.has(path) || globs.some((glob) => glob.match(path));
}
