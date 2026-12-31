// @io-wall-ok filesystem process
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { ownerDir } from './dev-owner-paths';
import {
  isOwnedProcess,
  isRecord,
  type OwnedProcess,
  type OwnerBoot,
  processSnapshot,
  sameProcess,
} from './dev-owner-process';

export function writeOwnerRecord(
  root: string,
  name: string,
  value: unknown
): void {
  const dir = ownerDir(root);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, path);
}

function isOwnedProcessOrNull(value: unknown): boolean {
  return value === null || isOwnedProcess(value);
}

function isOwnedProcessList(value: unknown): boolean {
  return Array.isArray(value) && value.every(isOwnedProcess);
}

function isOwnerBoot(value: unknown): value is OwnerBoot {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['root'] === 'string' &&
    isOwnedProcess(value['supervisor']) &&
    (value['launcher'] === undefined ||
      isOwnedProcessOrNull(value['launcher'])) &&
    (value['launchers'] === undefined || isOwnedProcessList(value['launchers']))
  );
}

export function ownerRecords<T>(
  root: string,
  prefix: string,
  isValid: (value: unknown) => value is T,
  names?: ReadonlySet<string>
): T[] {
  const dir = ownerDir(root);
  mkdirSync(dir, { recursive: true });
  return readdirSync(dir)
    .filter((name) => !names || names.has(name))
    .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
    .flatMap((name) => {
      const record = readOwnerRecord(dir, name, isValid);
      return record === undefined ? [] : [record];
    });
}

export function readOwnerRecord<T>(
  dir: string,
  name: string,
  isValid: (value: unknown) => value is T
): T | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    return isValid(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export const ownerBootRecords = (root: string) =>
  ownerRecords(root, 'boot-', isOwnerBoot);

export function ownerProcessRecords(
  root: string,
  rows?: readonly OwnedProcess[]
) {
  const names = rows && new Set(rows.map((row) => `pid-${row.pid}.json`));
  return ownerRecords(root, 'pid-', isOwnedProcess, names);
}

function ownerRecordMatches(
  previous: OwnedProcess | undefined,
  row: OwnedProcess,
  cwd: string
): boolean {
  return (
    previous !== undefined &&
    previous.boot === row.boot &&
    previous.cwd === cwd &&
    previous.command === row.command
  );
}

export function recordOwned(root: string, rows = processSnapshot()): void {
  const existing = ownerProcessRecords(root, rows);
  for (const row of rows) {
    if (row.root !== root || row.pid <= 1 || row.command.startsWith('ps '))
      continue;
    const previous = existing.find((entry) => sameProcess(entry, row));
    const cwd = row.cwd ?? previous?.cwd ?? root;
    if (ownerRecordMatches(previous, row, cwd)) continue;
    writeOwnerRecord(root, `pid-${row.pid}.json`, {
      ...row,
      cwd,
      stamp: { DEV_OWNER_ROOT: root, DEV_OWNER_BOOT: row.boot },
    });
  }
}
