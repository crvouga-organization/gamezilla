import { assert } from '@platform/assert-shared/singleton';
import type { ActorDefinition } from '@platform/async-shared/actor';
import { sqliteWireValue } from '@platform/sync-engine-shared/sqlite-wire-value';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

export const MAX_SQLITE_VARS = 999;

export type MergeBatch = {
  readonly table: string;
  readonly rows: readonly QueryRow[];
  readonly localCols: readonly string[];
  readonly nowIso: string;
  readonly skipInvalidIds: boolean;
};

type Binding = string | number | null;
export type MergeGroup = {
  readonly cols: readonly string[];
  readonly chunks: Binding[][];
};

function columnSet(keys: readonly string[], local: readonly string[]) {
  const supplied = new Set(keys);
  supplied.add('created_at');
  supplied.add('updated_at');
  return local.filter((key) => supplied.has(key));
}

function append(group: MergeGroup, row: QueryRow, nowIso: string) {
  let chunk = group.chunks.at(-1);
  if (!chunk || chunk.length + group.cols.length > MAX_SQLITE_VARS) {
    chunk = [];
    group.chunks.push(chunk);
  }
  for (const col of group.cols) {
    const value =
      row[col] ??
      (col === 'created_at' || col === 'updated_at' ? nowIso : null);
    const wire = sqliteWireValue(value);
    if (wire !== null && typeof wire !== 'string' && typeof wire !== 'number')
      throw new TypeError('Invalid SQLite binding');
    chunk.push(wire);
  }
}

export function planGroups({
  rows,
  localCols,
  table,
  skipInvalidIds,
  nowIso,
}: MergeBatch): MergeGroup[] {
  const groups = new Map<string, MergeGroup>();
  let previous: readonly string[] = [];
  let group: MergeGroup | undefined;
  for (const row of rows) {
    const id = row['id'];
    if (typeof id !== 'string' || !id.length) {
      if (skipInvalidIds) continue;
      assert.fail(`${table}: row id required`);
    }
    const keys = Object.keys(row);
    if (
      !group ||
      keys.length !== previous.length ||
      keys.some((key, i) => key !== previous[i])
    ) {
      previous = keys;
      const cols = columnSet(keys, localCols);
      assert.ok(cols.includes('id'), `${table}: id required`);
      const signature = cols.join('\0');
      group = groups.get(signature) ?? { cols, chunks: [] };
      groups.set(signature, group);
    }
    append(group, row, nowIso);
  }
  return [...groups.values()];
}

function strings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function validGroup(value: unknown): value is MergeGroup {
  return (
    !!value &&
    typeof value === 'object' &&
    'cols' in value &&
    strings(value.cols) &&
    'chunks' in value &&
    Array.isArray(value.chunks) &&
    value.chunks.every(Array.isArray)
  );
}

function hasDefaults(value: object) {
  return (
    'nowIso' in value &&
    typeof value.nowIso === 'string' &&
    'skipInvalidIds' in value &&
    typeof value.skipInvalidIds === 'boolean'
  );
}

function validBatch(value: unknown): value is MergeBatch {
  if (!value || typeof value !== 'object') return false;
  return (
    'table' in value &&
    typeof value.table === 'string' &&
    'rows' in value &&
    Array.isArray(value.rows) &&
    'localCols' in value &&
    strings(value.localCols) &&
    hasDefaults(value)
  );
}

export const mergePlan: ActorDefinition<MergeBatch, MergeGroup[]> = {
  name: 'sync-merge-plan',
  input: validBatch,
  output: (value): value is MergeGroup[] =>
    Array.isArray(value) && value.every(validGroup),
  create: () => planGroups,
};
