import type {
  DbHygieneFinding,
  DbHygieneSnapshot,
  DbHygieneThresholds,
  StatementHygieneRow,
} from './db-hygiene';

type IndexKey = {
  readonly column: string;
  readonly options: number;
  readonly opclass: string;
  readonly collation: string;
};

export type IndexHygieneRow = {
  readonly table_name: string;
  readonly index_name: string;
  readonly is_primary: boolean | string;
  readonly is_unique: boolean | string;
  readonly is_valid: boolean | string;
  readonly predicate: string | null;
  readonly access_method: string;
  readonly keys: readonly IndexKey[];
  readonly included_columns: readonly string[];
  readonly index_comment?: string | null;
};

function bool(value: boolean | string): boolean {
  return value === true || value === 't' || value === 'true';
}

type ParsedIndex = {
  readonly table: string;
  readonly name: string;
  readonly isPrimary: boolean;
  readonly isUnique: boolean;
  readonly isValid: boolean;
  readonly predicate: string;
  readonly accessMethod: string;
  readonly keys: readonly IndexKey[];
  readonly includedColumns: readonly string[];
  readonly retiring: boolean;
};

export function isRetiringIndex(
  row: Pick<IndexHygieneRow, 'index_name' | 'index_comment'>
): boolean {
  if (!/^autoidx_[a-z][a-z0-9_]{0,39}_[0-9a-f]{8}$/.test(row.index_name)) {
    return false;
  }
  if (!row.index_comment) return false;
  try {
    const metadata: unknown = JSON.parse(row.index_comment);
    return (
      typeof metadata === 'object' &&
      metadata !== null &&
      'name' in metadata &&
      metadata.name === row.index_name &&
      'deprecatedAt' in metadata &&
      typeof metadata.deprecatedAt === 'number' &&
      Number.isFinite(metadata.deprecatedAt)
    );
  } catch {
    return false;
  }
}

function parseIndexRow(row: IndexHygieneRow): ParsedIndex {
  return {
    table: row.table_name,
    name: row.index_name,
    isPrimary: bool(row.is_primary),
    isUnique: bool(row.is_unique),
    isValid: bool(row.is_valid),
    predicate: row.predicate ?? '',
    accessMethod: row.access_method,
    keys: row.keys,
    includedColumns: row.included_columns,
    retiring: isRetiringIndex(row),
  };
}

function coversIndex(covering: ParsedIndex, index: ParsedIndex): boolean {
  return (
    covering.accessMethod === 'btree' &&
    index.accessMethod === 'btree' &&
    covering.predicate === index.predicate &&
    index.keys.length > 0 &&
    index.keys.every((key, position) => {
      const other = covering.keys[position];
      return (
        other !== undefined &&
        key.column === other.column &&
        key.options === other.options &&
        key.opclass === other.opclass &&
        key.collation === other.collation
      );
    }) &&
    index.includedColumns.every(
      (column) =>
        covering.includedColumns.includes(column) ||
        covering.keys.some((key) => key.column === column)
    )
  );
}

function describeIndexColumns(index: ParsedIndex): string {
  return [
    ...index.keys.map((key) => key.column),
    ...index.includedColumns,
  ].join(', ');
}

function redundantIndexRemediation(name: string): string {
  if (name.startsWith('autoidx_')) {
    return `Review the workload index plan for ${name} and let index reconciliation retire it after the plan no longer requires it.`;
  }
  if (name.startsWith('ix_')) {
    return `Remove ${name} from table definitions and add it to RETIRED_DECLARED_INDEX_NAMES.`;
  }
  return `Confirm that ${name} is unnecessary and retire it through the schema that manages it.`;
}

function isRedundancyReplacement(
  other: ParsedIndex,
  index: ParsedIndex
): boolean {
  return (
    other.name !== index.name &&
    !other.retiring &&
    coversIndex(other, index) &&
    (!coversIndex(index, other) ||
      index.retiring ||
      other.isUnique ||
      other.isPrimary ||
      other.name < index.name)
  );
}

export function evaluateIndexHygiene(
  rows: readonly IndexHygieneRow[],
  findings: DbHygieneFinding[]
): void {
  const parsed = rows.map(parseIndexRow);
  const byTable = new Map<string, ParsedIndex[]>();
  for (const ix of parsed) {
    if (!ix.isValid) {
      findings.push({
        kind: 'invalid_index',
        summary: `Invalid index ${ix.name} on ${ix.table} (${describeIndexColumns(ix)})`,
        remediation: `Remove invalid index ${ix.name} concurrently and let schema reconciliation rebuild it.`,
      });
      continue;
    }
    const list = byTable.get(ix.table) ?? [];
    list.push(ix);
    byTable.set(ix.table, list);
  }
  for (const [table, indexes] of byTable) {
    for (const ix of indexes) {
      if (ix.isPrimary || ix.isUnique) continue;
      const covering = indexes.find((other) =>
        isRedundancyReplacement(other, ix)
      );
      if (covering !== undefined) {
        findings.push({
          kind: 'redundant_index',
          summary: `Redundant index ${ix.name} on ${table} (${describeIndexColumns(ix)}) is prefix-covered by ${covering.name} (${describeIndexColumns(covering)})`,
          remediation: redundantIndexRemediation(ix.name),
        });
      }
    }
  }
}

export const MAX_DATABASE_BYTES = 5_000_000_000;

export type StorageHygieneRow = {
  readonly table_name: string;
  readonly table_bytes: number | string;
  readonly database_bytes: number | string;
};

export function describeStorage(rows: readonly StorageHygieneRow[]): string {
  const total = Number(rows[0]?.database_bytes ?? 0) / 1_000_000_000;
  const largest = rows.map(
    (row) =>
      `${row.table_name} ${String(Math.round(Number(row.table_bytes) / 1_000_000))} MB`
  );
  return `${total.toFixed(2)} GB stored. Largest: ${largest.join(', ') || 'unreadable'}`;
}

export function evaluateStorage(
  rows: readonly StorageHygieneRow[],
  findings: DbHygieneFinding[]
): void {
  const bytes = Number(rows[0]?.database_bytes ?? 0);
  if (bytes > 0 && bytes <= MAX_DATABASE_BYTES) return;
  findings.push({
    kind: 'storage_near_plan_limit',
    summary: `${describeStorage(rows)} (limit ${(MAX_DATABASE_BYTES / 1_000_000_000).toFixed(2)} GB)`,
    remediation:
      'Give the fastest growing table a retention period before the plan has to grow.',
  });
}

export function num(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function totalSchemaScans(snapshot: DbHygieneSnapshot): number {
  let total = 0;
  for (const row of snapshot.indexUsage) total += num(row.idx_scan);
  for (const row of snapshot.tableScans) {
    total += num(row.seq_scan) + num(row.idx_scan);
  }
  return total;
}

export function evaluateUnusedIndexes(
  snapshot: DbHygieneSnapshot,
  thresholds: DbHygieneThresholds,
  findings: DbHygieneFinding[]
): void {
  if (totalSchemaScans(snapshot) < thresholds.minActivityScansForUnusedCheck) {
    return;
  }
  for (const row of snapshot.indexUsage) {
    const scans = num(row.idx_scan);
    const bytes = num(row.index_bytes);
    if (scans !== 0 || bytes < thresholds.minUnusedIndexBytes) continue;
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    findings.push({
      kind: 'unused_large_index',
      summary: `Unused non-unique index ${row.index_name} on ${row.table_name} (${mb} MiB, 0 scans)`,
      remediation: `Verify whether ${row.index_name} is still required; if not, retire it to reduce write amplification and memory pressure.`,
    });
  }
}

export function evaluateHotSeqScans(
  tableScans: DbHygieneSnapshot['tableScans'],
  thresholds: DbHygieneThresholds,
  findings: DbHygieneFinding[]
): void {
  for (const row of tableScans) {
    const live = num(row.n_live_tup);
    const seq = num(row.seq_scan);
    const idx = num(row.idx_scan);
    const avgRows = seq > 0 ? num(row.seq_tup_read) / seq : 0;
    const hot =
      live >= thresholds.minSeqScanLiveRows &&
      seq >= thresholds.minSeqScans &&
      avgRows >= thresholds.minSeqRowsPerScan &&
      seq > idx * thresholds.maxSeqToIdxScanRatio;
    if (!hot) continue;
    findings.push({
      kind: 'excessive_seq_scan',
      summary: `Table ${row.table_name} has ${String(seq)} seq scans vs ${String(idx)} idx scans (avg ${Math.round(avgRows)} rows/scan across ${String(live)} live rows)`,
      remediation: `Inspect queries hitting ${row.table_name} and add a covering or partial index for the hot predicates.`,
    });
  }
}

function deltaCount(
  current: number | string,
  previous: number | string
): number {
  return num(current) - num(previous);
}

function recentStatement(
  current: StatementHygieneRow,
  previous: StatementHygieneRow | undefined
): StatementHygieneRow | undefined {
  if (previous === undefined) return current;
  const calls = deltaCount(current.calls, previous.calls);
  const total = deltaCount(current.total_exec_ms, previous.total_exec_ms);
  if (num(current.calls) < num(previous.calls) || total < 0) return current;
  if (calls <= 0) return undefined;
  const rows = Math.max(0, deltaCount(current.rows, previous.rows));
  return {
    query_id: current.query_id,
    query: current.query,
    calls,
    total_exec_ms: total,
    mean_exec_ms: total / calls,
    rows,
  };
}

export function oncePerQuery(
  rows: readonly StatementHygieneRow[]
): ReadonlyMap<string, StatementHygieneRow> {
  const byQuery = new Map<string, StatementHygieneRow>();
  for (const row of rows) {
    const seen = byQuery.get(row.query_id);
    const calls = num(row.calls) + num(seen?.calls ?? 0);
    const total = num(row.total_exec_ms) + num(seen?.total_exec_ms ?? 0);
    byQuery.set(row.query_id, {
      query_id: row.query_id,
      query: row.query,
      calls,
      total_exec_ms: total,
      mean_exec_ms: calls > 0 ? total / calls : 0,
      rows: num(row.rows) + num(seen?.rows ?? 0),
    });
  }
  return byQuery;
}

function counterOf({ query_id, role_id = '' }: StatementHygieneRow): string {
  return `${query_id} ${role_id}`;
}

/**
 * Compares each role's counter with itself. Postgres drops counters that are
 * seldom used, so the sum over the roles of a query can fall without a reset.
 */
function statementsSince(
  previous: readonly StatementHygieneRow[],
  current: readonly StatementHygieneRow[]
): StatementHygieneRow[] {
  const isPerRole = previous.every(({ role_id }) => role_id !== undefined);
  const countersOf = (rows: readonly StatementHygieneRow[]) =>
    isPerRole ? rows : [...oncePerQuery(rows).values()];
  const prior = new Map(
    countersOf(previous).map((row) => [counterOf(row), row])
  );
  const recent = countersOf(current).flatMap(
    (row) => recentStatement(row, prior.get(counterOf(row))) ?? []
  );
  return [...oncePerQuery(recent).values()];
}

export function snapshotWithRecentStatements(
  current: DbHygieneSnapshot,
  previous: readonly StatementHygieneRow[]
): DbHygieneSnapshot {
  return {
    ...current,
    statements: statementsSince(previous, current.statements),
  };
}
