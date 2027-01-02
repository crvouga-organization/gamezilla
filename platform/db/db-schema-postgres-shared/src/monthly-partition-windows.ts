import { assert } from '@platform/assert-shared/singleton';

export type MonthlyPartitionStrategy = 'timestamp' | 'month_prefix';

export type MonthSlot = {
  readonly year: number;
  readonly month: number;
};

export type MonthlyPartitionPolicy = {
  readonly table: string;
  readonly column: string;
  readonly strategy: MonthlyPartitionStrategy;
  readonly monthsBehind?: number;
  readonly monthsAhead?: number;
};

export type MonthlyPartitionWindow = {
  readonly table: string;
  readonly partitionName: string;
  readonly year: number;
  readonly month: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly lowerBound: string;
  readonly upperBound: string;
};

const PG_IDENT_RE = /^[a-z][a-z0-9_]{0,62}$/;
const MAX_PARTITION_PARENT_LENGTH = 54;
const DEFAULT_MONTHS_BEHIND = 0;
const DEFAULT_MONTHS_AHEAD = 2;
const RANGE_BOUND_RE =
  /^FOR\s+VALUES\s+FROM\s+\('([^']+)'\)\s+TO\s+\('([^']+)'\)$/i;

export function assertValidPartitionParent(table: string): void {
  assert.ok(
    PG_IDENT_RE.test(table),
    `partition parent table must be a valid snake_case identifier: ${table}`
  );
  assert.ok(
    table.length <= MAX_PARTITION_PARENT_LENGTH,
    `partition parent table name exceeds ${String(MAX_PARTITION_PARENT_LENGTH)} characters: ${table}`
  );
}

function assertValidMonthSlot(slot: MonthSlot): void {
  assert.ok(
    Number.isInteger(slot.year) && slot.year >= 1970 && slot.year <= 9999,
    'partition year must be a 4-digit UTC year >= 1970'
  );
  assert.inRange(slot.month, 1, 12, 'partition month must be 1..12');
  assert.ok(
    Number.isInteger(slot.month),
    'partition month must be a whole integer'
  );
}

export function monthSlotFromMs(ms: number): MonthSlot {
  assert.number(ms, 'timestamp ms must be a finite number');
  const date = new Date(ms);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
  };
}

export function addMonths(slot: MonthSlot, deltaMonths: number): MonthSlot {
  assertValidMonthSlot(slot);
  assert.ok(
    Number.isInteger(deltaMonths),
    'deltaMonths must be a whole integer'
  );
  const total = slot.year * 12 + (slot.month - 1) + deltaMonths;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const next = { year, month };
  assertValidMonthSlot(next);
  return next;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatMonthPrefix(slot: MonthSlot): string {
  assertValidMonthSlot(slot);
  return `${String(slot.year)}-${pad2(slot.month)}`;
}

export function monthlyPartitionName(table: string, slot: MonthSlot): string {
  assertValidPartitionParent(table);
  assertValidMonthSlot(slot);
  const name = `${table}_p${String(slot.year)}_${pad2(slot.month)}`;
  assert.ok(
    name.length <= 63,
    'partition name must fit Postgres 63-byte limit'
  );
  return name;
}

export function parseMonthlyPartitionName(
  table: string,
  partitionName: string
): MonthSlot | null {
  assertValidPartitionParent(table);
  const prefix = `${table}_p`;
  if (!partitionName.startsWith(prefix)) return null;
  const suffix = partitionName.slice(prefix.length);
  const match = /^(\d{4})_(0[1-9]|1[0-2])$/.exec(suffix);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1970) return null;
  return { year, month };
}

export function monthlyPartitionWindow(
  table: string,
  slot: MonthSlot,
  strategy: MonthlyPartitionStrategy
): MonthlyPartitionWindow {
  assertValidPartitionParent(table);
  assertValidMonthSlot(slot);
  const next = addMonths(slot, 1);
  const startMs = Date.UTC(slot.year, slot.month - 1, 1, 0, 0, 0, 0);
  const endMs = Date.UTC(next.year, next.month - 1, 1, 0, 0, 0, 0);
  const lowerBound =
    strategy === 'timestamp'
      ? new Date(startMs).toISOString()
      : formatMonthPrefix(slot);
  const upperBound =
    strategy === 'timestamp'
      ? new Date(endMs).toISOString()
      : formatMonthPrefix(next);
  return {
    table,
    partitionName: monthlyPartitionName(table, slot),
    year: slot.year,
    month: slot.month,
    startMs,
    endMs,
    lowerBound,
    upperBound,
  };
}

export function plannedMonthlyPartitions(
  policy: MonthlyPartitionPolicy,
  nowMs: number
): readonly MonthlyPartitionWindow[] {
  assertValidPartitionParent(policy.table);
  const behind = policy.monthsBehind ?? DEFAULT_MONTHS_BEHIND;
  const ahead = policy.monthsAhead ?? DEFAULT_MONTHS_AHEAD;
  assert.ok(
    Number.isInteger(behind) && behind >= 0 && behind <= 24,
    'monthsBehind must be an integer in 0..24'
  );
  assert.ok(
    Number.isInteger(ahead) && ahead >= 0 && ahead <= 24,
    'monthsAhead must be an integer in 0..24'
  );
  const current = monthSlotFromMs(nowMs);
  const windows: MonthlyPartitionWindow[] = [];
  for (let offset = -behind; offset <= ahead; offset += 1) {
    windows.push(
      monthlyPartitionWindow(
        policy.table,
        addMonths(current, offset),
        policy.strategy
      )
    );
  }
  return windows;
}

function parsePgTimestampMs(literal: string): number {
  const normalized = literal
    .trim()
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00');
  return Date.parse(normalized);
}

export function parseRangeBoundExpr(
  boundExpr: string
): { readonly lower: string; readonly upper: string } | null {
  const match = RANGE_BOUND_RE.exec(boundExpr.trim());
  if (match === null) return null;
  const lower = match[1];
  const upper = match[2];
  if (lower === undefined || upper === undefined) return null;
  return { lower, upper };
}

export function verifiedPartitionWindow(
  table: string,
  partitionName: string,
  boundExpr: string,
  strategy: MonthlyPartitionStrategy
): MonthlyPartitionWindow | null {
  const slot = parseMonthlyPartitionName(table, partitionName);
  if (slot === null) return null;
  const parsed = parseRangeBoundExpr(boundExpr);
  if (parsed === null) return null;
  const expected = monthlyPartitionWindow(table, slot, strategy);
  if (strategy === 'month_prefix') {
    return parsed.lower === expected.lowerBound &&
      parsed.upper === expected.upperBound
      ? expected
      : null;
  }
  const startMs = parsePgTimestampMs(parsed.lower);
  const endMs = parsePgTimestampMs(parsed.upper);
  return startMs === expected.startMs && endMs === expected.endMs
    ? expected
    : null;
}

export function isMonthlyPartitionExpired(
  window: MonthlyPartitionWindow,
  cutoff:
    | { readonly strategy: 'timestamp'; readonly cutoffMs: number }
    | { readonly strategy: 'month_prefix'; readonly cutoffPrefix: string }
): boolean {
  if (cutoff.strategy === 'month_prefix') {
    assert.ok(
      /^\d{4}-(0[1-9]|1[0-2])$/.test(cutoff.cutoffPrefix),
      'cutoffPrefix must be YYYY-MM'
    );
    return window.upperBound <= cutoff.cutoffPrefix;
  }
  assert.number(cutoff.cutoffMs, 'cutoffMs must be a finite number');
  return window.endMs <= cutoff.cutoffMs;
}
