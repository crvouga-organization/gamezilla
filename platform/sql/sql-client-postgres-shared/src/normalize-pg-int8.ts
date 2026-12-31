import type { Sql } from '@platform/sql-shared/sql';
import type { QueryResult, QueryResultRow } from './pg-types';

const NORMALIZE_STEP_LIMIT = 10_000_000;

type NormalizeTask = {
  readonly source: unknown;
  readonly place: (value: unknown) => void;
};

export function bigintToJsonSafe(value: bigint): number | string {
  const text = value.toString();
  const asNumber = +text;
  if (Number.isSafeInteger(asNumber) && String(asNumber) === text) {
    return asNumber;
  }
  return text;
}

export function normalizePgValue(value: unknown): unknown {
  let result: unknown;
  const pending: NormalizeTask[] = [
    {
      source: value,
      place: (normalized) => {
        result = normalized;
      },
    },
  ];
  for (let step = 0; step < NORMALIZE_STEP_LIMIT; step++) {
    const task = pending.pop();
    if (task === undefined) return result;
    pushReversed(pending, expandNormalizeTask(task));
  }
  if (pending.length === 0) return result;
  throw new RangeError(
    `normalizePgValue needs more than ${NORMALIZE_STEP_LIMIT} steps`
  );
}

export function normalizePgRows<T extends Record<string, unknown>>(
  rows: readonly T[]
): T[] {
  return rows.map((row) => normalizePgRow(row));
}

function normalizePgRow<T extends Record<string, unknown>>(row: T): T {
  if (!isPlainObject(row)) return row;
  const overrides: Record<string, unknown> = Object.create(null);
  for (const [key, nested] of Object.entries(row)) {
    overrides[key] = normalizePgValue(nested);
  }
  return { ...row, ...overrides };
}

function pushReversed(
  pending: NormalizeTask[],
  tasks: readonly NormalizeTask[]
): void {
  for (let index = tasks.length - 1; index >= 0; index--) {
    const task = tasks[index];
    if (task !== undefined) pending.push(task);
  }
}

function instantText(moment: Date): string | Date {
  return Number.isNaN(moment.getTime()) ? moment : moment.toISOString();
}

function expandNormalizeTask(task: NormalizeTask): readonly NormalizeTask[] {
  const { source, place } = task;
  if (typeof source === 'bigint') {
    place(bigintToJsonSafe(source));
    return [];
  }
  if (source instanceof Date) {
    place(instantText(source));
    return [];
  }
  if (Array.isArray(source)) return expandArray(source, place);
  if (isPlainObject(source)) return expandObject(source, place);
  place(source);
  return [];
}

function expandArray(
  source: readonly unknown[],
  place: (value: unknown) => void
): NormalizeTask[] {
  const out = new Array<unknown>(source.length);
  place(out);
  const tasks: NormalizeTask[] = [];
  source.forEach((item, index) => {
    tasks.push({
      source: item,
      place: (value) => {
        out[index] = value;
      },
    });
  });
  return tasks;
}

function expandObject(
  source: Record<string, unknown>,
  place: (value: unknown) => void
): NormalizeTask[] {
  const out = { ...source };
  place(out);
  return Object.entries(source).map(([key, nested]) => ({
    source: nested,
    place: (value: unknown) => {
      out[key] = value;
    },
  }));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function pgQueryRows<T extends QueryResultRow = QueryResultRow>(
  res: QueryResult<T>
): T[];
export function pgQueryRows<T extends QueryResultRow>(
  res: QueryResult,
  statement: Sql<T>
): T[];
export function pgQueryRows(res: QueryResult): QueryResultRow[] {
  const integerColumns =
    res.fields?.filter((field) => field.dataTypeID === 20) ?? [];
  const rows = (res.rows ?? []).map((row) =>
    withInt8FieldsNormalized(row, integerColumns)
  );
  return normalizePgRows(rows);
}

function withInt8FieldsNormalized<T extends QueryResultRow>(
  row: T,
  integerColumns: readonly { readonly name: string }[]
): T {
  const overrides: QueryResultRow = Object.create(null);
  for (const field of integerColumns) {
    const value = row[field.name];
    if (typeof value === 'string' && /^-?\d+$/.test(value)) {
      overrides[field.name] = bigintToJsonSafe(BigInt(value));
    }
  }
  return { ...row, ...overrides };
}
