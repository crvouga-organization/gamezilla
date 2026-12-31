// @io-wall-ok filesystem process environment
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  COLUMN_TYPES,
  type ColumnType,
  type Snapshot,
} from '@platform/db-schema-shared/types';

export type SchemaSnapshotFile = {
  readonly release: number;
  readonly snapshot: Snapshot;
};

export const SNAPSHOT_PATH = resolve(
  import.meta.dir,
  '..',
  'schema-snapshot.json'
);

const SNAPSHOT_REPO_PATH =
  'product/app-shell/app-shell-server/schema-snapshot.json';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMapOf(value: unknown, check: (entry: unknown) => boolean): boolean {
  return isRecord(value) && Object.values(value).every(check);
}

function isArrayOf(
  value: unknown,
  check: (entry: unknown) => boolean
): boolean {
  return Array.isArray(value) && value.every(check);
}

function isColumnType(value: unknown): value is ColumnType {
  return COLUMN_TYPES.some((type) => type === value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isNamedNote(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value['name'] === 'string' &&
    typeof value['note'] === 'string'
  );
}

function isRetiredColumn(value: unknown): boolean {
  return (
    isRecord(value) &&
    isColumnType(value['type']) &&
    typeof value['note'] === 'string'
  );
}

function isPhysicalOverride(value: unknown): boolean {
  return (
    isRecord(value) &&
    isOptionalString(value['postgres']) &&
    isOptionalString(value['sqlite'])
  );
}

function isIndexDef(value: unknown): boolean {
  return (
    isArrayOf(value, (column) => typeof column === 'string') &&
    Array.isArray(value) &&
    value.length > 0
  );
}

function isSnapshot(value: unknown): value is Snapshot {
  return (
    isRecord(value) &&
    isMapOf(value['tables'], (table) => isMapOf(table, isColumnType)) &&
    isMapOf(value['retiredColumns'], (table) =>
      isMapOf(table, isRetiredColumn)
    ) &&
    isMapOf(value['physicalOverrides'], (table) =>
      isMapOf(table, isPhysicalOverride)
    ) &&
    (value['onlineCopies'] === undefined ||
      isMapOf(value['onlineCopies'], (columns) =>
        isMapOf(columns, (from) => typeof from === 'string')
      )) &&
    isArrayOf(value['retiredTables'], isNamedNote) &&
    isArrayOf(value['indexes'], isIndexDef) &&
    isArrayOf(value['uniqueIndexes'], isIndexDef)
  );
}

function parseSnapshotFile(value: unknown): SchemaSnapshotFile | null {
  if (!isRecord(value)) return null;
  const release = value['release'];
  const snapshot = value['snapshot'];
  if (
    typeof release !== 'number' ||
    !Number.isSafeInteger(release) ||
    release < 1
  ) {
    return null;
  }
  return isSnapshot(snapshot) ? { release, snapshot } : null;
}

export function readSnapshotFile(
  path = SNAPSHOT_PATH
): SchemaSnapshotFile | null {
  if (!existsSync(path)) return null;
  const file = parseSnapshotFile(JSON.parse(readFileSync(path, 'utf8')));
  if (file === null) {
    throw new Error(
      `schema snapshot at ${path} does not have the snapshot shape`
    );
  }
  return file;
}

export function serializeSnapshotFile(file: SchemaSnapshotFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

function readBaselineSnapshot(
  ref = process.env['PR_BASE'] || 'origin/main'
): SchemaSnapshotFile | null {
  const result = Bun.spawnSync(
    ['git', 'show', `${ref}:${SNAPSHOT_REPO_PATH}`],
    { stdout: 'pipe', stderr: 'ignore' }
  );
  if (result.exitCode !== 0) return null;
  try {
    return parseSnapshotFile(JSON.parse(result.stdout.toString()));
  } catch {
    return null;
  }
}

export function schemaHistory(): SchemaSnapshotFile[] {
  const base = process.env['PR_BASE'];
  if (!base) {
    const local = readBaselineSnapshot();
    return local ? [local] : [];
  }
  if (!/^[0-9a-f]{40}$/.test(base))
    throw new Error('Expected a schema baseline commit');
  const log = Bun.spawnSync(
    [
      'git',
      'log',
      '--reverse',
      '--first-parent',
      '--format=%H',
      `${base}..HEAD`,
      '--',
      SNAPSHOT_REPO_PATH,
    ],
    { stdout: 'pipe', stderr: 'ignore' }
  );
  if (log.exitCode !== 0) throw new Error('Unable to read schema history');
  const changes = log.stdout.toString().trim().split('\n').filter(Boolean);
  return [base, ...changes].map((ref) => {
    const file = readBaselineSnapshot(ref);
    if (!file)
      throw new Error(`Missing or unreadable schema snapshot at ${ref}`);
    return file;
  });
}
