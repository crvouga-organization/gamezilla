import { present } from '@platform/assert-shared/present';
import type { DialectCaps } from './dialect-caps';
import { fingerprintForIndexDef } from './index-fingerprint';
import { normalizePgPhysical, PG_TYPE_SQL, sqlitePhysicalOf } from './type-map';
import type {
  ColumnType,
  DeclaredColumn,
  DriftError,
  IndexDef,
  IntrospectedCatalog,
  IntrospectedColumn,
  IntrospectedTable,
  ReadonlyDeclaredSchema,
  RetiredColumn,
} from './types';
import {
  MANAGED_IMPLICIT_COLUMN_NAMES,
  MANAGED_IMPLICIT_COLUMNS,
} from './types';

type DeltaKind = 'additive' | 'expand' | 'forbidden' | 'repair';

type ClassifiedColumnDelta = {
  readonly table: string;
  readonly column: string;
  readonly kind: DeltaKind;
  readonly reason: string;
  readonly declared?: DeclaredColumn;
  readonly existing?: IntrospectedColumn;
};

export type ClassifiedDelta = {
  readonly drift: readonly DriftError[];
  readonly columnDeltas: readonly ClassifiedColumnDelta[];
  readonly preservedExtras: readonly {
    readonly table: string;
    readonly column: string;
  }[];
  readonly retiredExtras: readonly {
    readonly table: string;
    readonly column: string;
  }[];
};

type MutableClassified = {
  drift: DriftError[];
  columnDeltas: ClassifiedColumnDelta[];
  preservedExtras: { table: string; column: string }[];
  retiredExtras: { table: string; column: string }[];
};

export function retiredColumnsOf(
  declared: ReadonlyDeclaredSchema,
  tableName: string
): readonly RetiredColumn[] {
  const out: RetiredColumn[] = [];
  for (const [key, entry] of declared.retiredColumns) {
    if (key.slice(0, key.lastIndexOf('.')) === tableName) out.push(entry);
  }
  return out;
}
export function desiredColumns(
  declared: ReadonlyDeclaredSchema,
  table: string
): Map<string, DeclaredColumn> {
  const cols = new Map<string, DeclaredColumn>();
  for (const name of MANAGED_IMPLICIT_COLUMN_NAMES) {
    cols.set(name, { type: MANAGED_IMPLICIT_COLUMNS[name] });
  }
  const declaredTable = present(
    declared.tables[table],
    `declared table ${table}`
  );
  for (const [name, col] of Object.entries(declaredTable)) {
    cols.set(name, col);
  }
  return cols;
}

export function findColumn(
  table: IntrospectedTable,
  name: string
): IntrospectedColumn | undefined {
  return table.columns.find((c) => c.name === name);
}

function expectedPhysicalOf(
  expected: ColumnType,
  mode: 'postgres' | 'sqlite',
  declared?: DeclaredColumn
): string {
  if (mode === 'sqlite') {
    return declared?.physicalSqlite ?? sqlitePhysicalOf(expected);
  }
  return normalizePgPhysical(
    declared?.physicalPostgres ?? pgPhysicalOf(expected)
  );
}

function isLosslessIntegerWiden(
  expected: DeclaredColumn,
  physical: string,
  mode: 'postgres' | 'sqlite'
): boolean {
  if (mode !== 'postgres') return false;
  if (expected.type !== 'integer') return false;
  if (expected.physicalPostgres !== undefined) return false;
  const actual = normalizePgPhysical(physical);
  return actual === 'int2' || actual === 'int4';
}

export function logicalTypeMatch(
  expected: ColumnType,
  actual: string,
  mode: 'postgres' | 'sqlite',
  declared?: DeclaredColumn
): boolean {
  const expectedPhysical = expectedPhysicalOf(expected, mode, declared);
  if (mode === 'sqlite') {
    return expectedPhysical.toUpperCase() === actual.toUpperCase();
  }
  return expectedPhysical === normalizePgPhysical(actual);
}

function pgPhysicalOf(token: ColumnType): string {
  return PG_TYPE_SQL[token];
}

function nullabilityOk(col: IntrospectedColumn): boolean {
  if (col.isPrimaryKey || col.name === 'id') {
    return !col.nullable;
  }
  return col.nullable;
}

function hasLifecycleSource(col: DeclaredColumn): boolean {
  return (
    col.renamedFrom !== undefined ||
    col.widenedFrom !== undefined ||
    col.backfill !== undefined
  );
}

function retiredColumnsForTable(
  declared: ReadonlyDeclaredSchema,
  tableName: string
): Map<string, RetiredColumn> {
  const out = new Map<string, RetiredColumn>();
  for (const [key, entry] of declared.retiredColumns) {
    const separator = key.lastIndexOf('.');
    if (key.slice(0, separator) === tableName) {
      out.set(entry.name, entry);
    }
  }
  return out;
}

function classifyRetiredColumn(args: {
  tableName: string;
  col: IntrospectedColumn;
  retired: RetiredColumn;
  mode: 'postgres' | 'sqlite';
  out: MutableClassified;
}): void {
  const { tableName, col, retired, mode, out } = args;
  out.retiredExtras.push({ table: tableName, column: col.name });
  const declared: DeclaredColumn = { type: retired.type };
  if (!logicalTypeMatch(retired.type, col.physical, mode, declared)) {
    if (!isLosslessIntegerWiden(declared, col.physical, mode)) {
      const wanted = expectedPhysicalOf(retired.type, mode, declared);
      out.drift.push({
        path: `${tableName}.${col.name}`,
        message: `retired column changed shape: expected '${retired.type}' (${wanted}), found '${String(col.type)}' (${col.physical}) — old clients still read it`,
      });
      out.columnDeltas.push({
        table: tableName,
        column: col.name,
        kind: 'forbidden',
        reason: 'retired column shape changed',
        existing: col,
      });
      return;
    }
    out.columnDeltas.push({
      table: tableName,
      column: col.name,
      kind: 'repair',
      reason: 'widen integer',
      declared,
      existing: col,
    });
  }
  if (mode === 'postgres' && !col.nullable && !col.isPrimaryKey) {
    out.columnDeltas.push({
      table: tableName,
      column: col.name,
      kind: 'repair',
      reason: 'drop not null',
      declared,
      existing: col,
    });
  }
  if (mode === 'sqlite') classifyUnwrittenNotNull(tableName, col, out);
}

function classifyUnwrittenNotNull(
  tableName: string,
  col: IntrospectedColumn,
  out: MutableClassified
): void {
  if (col.nullable || col.isPrimaryKey) return;
  out.drift.push({
    path: `${tableName}.${col.name}`,
    message:
      'column is NOT NULL but this build never writes it, so every insert would fail',
  });
  out.columnDeltas.push({
    table: tableName,
    column: col.name,
    kind: 'forbidden',
    reason: 'not null, never written',
    existing: col,
  });
}

function laterExpansion(
  declared: ReadonlyDeclaredSchema,
  col: IntrospectedColumn
): boolean {
  return (
    declared.release !== undefined &&
    col.addedInRelease !== undefined &&
    col.addedInRelease > declared.release &&
    col.nullable &&
    !col.isPrimaryKey &&
    col.columnDefault == null
  );
}

function classifyExtraColumn(args: {
  tableName: string;
  col: IntrospectedColumn;
  declared: ReadonlyDeclaredSchema;
  caps: DialectCaps;
  mode: 'postgres' | 'sqlite';
  out: MutableClassified;
}): void {
  const { tableName, col, declared, caps, mode, out } = args;
  const retired = retiredColumnsForTable(declared, tableName).get(col.name);
  if (retired !== undefined) {
    classifyRetiredColumn({ tableName, col, retired, mode, out });
    return;
  }
  if (caps.undeclaredColumns === 'preserve' || laterExpansion(declared, col)) {
    out.preservedExtras.push({ table: tableName, column: col.name });
    classifyUnwrittenNotNull(tableName, col, out);
    return;
  }
  out.drift.push({
    path: `${tableName}.${col.name}`,
    message:
      'column not declared by this build — either this build is older than the database, or the column was removed without a retiredColumns entry',
  });
  out.columnDeltas.push({
    table: tableName,
    column: col.name,
    kind: 'forbidden',
    reason: 'extra column without a retiredColumns tombstone',
    existing: col,
  });
}

function classifyTypeMismatch(args: {
  tableName: string;
  col: IntrospectedColumn;
  expected: DeclaredColumn;
  mode: 'postgres' | 'sqlite';
  out: MutableClassified;
}): void {
  const { tableName, col, expected, mode, out } = args;
  if (isLosslessIntegerWiden(expected, col.physical, mode)) {
    out.columnDeltas.push({
      table: tableName,
      column: col.name,
      kind: 'repair',
      reason: 'widen integer',
      declared: expected,
      existing: col,
    });
    return;
  }
  const hint = hasLifecycleSource(expected)
    ? ' (use a new column + widenedFrom/renamedFrom + retire the old one; never ALTER TYPE)'
    : '';
  const wanted = expectedPhysicalOf(expected.type, mode, expected);
  out.drift.push({
    path: `${tableName}.${col.name}`,
    message: `column type mismatch: expected '${expected.type}' (${wanted}), found '${String(col.type)}' (${col.physical})${hint}`,
  });
  out.columnDeltas.push({
    table: tableName,
    column: col.name,
    kind: 'forbidden',
    reason: hasLifecycleSource(expected)
      ? 'in-place type change'
      : 'type mismatch',
    declared: expected,
    existing: col,
  });
}

function classifyNullability(args: {
  tableName: string;
  col: IntrospectedColumn;
  expected: DeclaredColumn;
  mode: 'postgres' | 'sqlite';
  out: MutableClassified;
}): void {
  const { tableName, col, expected, mode, out } = args;
  const mustBeNullable = !(col.isPrimaryKey || col.name === 'id');
  if (mode === 'postgres' && mustBeNullable && !col.nullable) {
    out.columnDeltas.push({
      table: tableName,
      column: col.name,
      kind: 'repair',
      reason: 'drop not null',
      declared: expected,
      existing: col,
    });
    return;
  }
  out.drift.push({
    path: `${tableName}.${col.name}`,
    message:
      'column nullability mismatch (non-PK columns must be nullable; id must be NOT NULL)',
  });
  out.columnDeltas.push({
    table: tableName,
    column: col.name,
    kind: 'forbidden',
    reason: 'nullability mismatch',
    declared: expected,
    existing: col,
  });
}

function classifyExistingColumns(args: {
  tableName: string;
  existing: IntrospectedTable;
  desired: Map<string, DeclaredColumn>;
  declared: ReadonlyDeclaredSchema;
  caps: DialectCaps;
  mode: 'postgres' | 'sqlite';
  out: MutableClassified;
}): void {
  const { tableName, existing, desired, declared, caps, mode, out } = args;
  for (const col of existing.columns) {
    if (col.isPrimaryKey !== (col.name === 'id')) {
      out.drift.push({
        path: `${tableName}.${col.name}`,
        message:
          'the primary key must consist of id alone — reconcile cannot safely replace it on an existing table',
      });
    }
    const expected = desired.get(col.name);
    if (expected === undefined) {
      classifyExtraColumn({
        tableName,
        col,
        declared,
        caps,
        mode,
        out,
      });
      continue;
    }
    if (!logicalTypeMatch(expected.type, col.physical, mode, expected)) {
      classifyTypeMismatch({ tableName, col, expected, mode, out });
    }
    if (!nullabilityOk(col)) {
      classifyNullability({ tableName, col, expected, mode, out });
    }
  }
}

function classifyMissingColumns(args: {
  tableName: string;
  existing: IntrospectedTable;
  desired: Map<string, DeclaredColumn>;
  out: MutableClassified;
}): void {
  const { tableName, existing, desired, out } = args;
  for (const [colName, declaredCol] of desired) {
    if (findColumn(existing, colName)) continue;
    if (colName === 'id') {
      out.drift.push({
        path: `${tableName}.id`,
        message:
          'primary key column is missing from an existing table — adding it would leave a nullable id, so reconcile refuses; restore the id column by hand',
      });
      continue;
    }
    const kind: DeltaKind = hasLifecycleSource(declaredCol)
      ? 'expand'
      : 'additive';
    out.columnDeltas.push({
      table: tableName,
      column: colName,
      kind,
      reason:
        kind === 'expand'
          ? 'new column with lifecycle (rename/backfill/widen)'
          : 'new column',
      declared: declaredCol,
    });
  }
}

export function classifyDelta(args: {
  readonly declared: ReadonlyDeclaredSchema;
  readonly catalog: IntrospectedCatalog;
  readonly caps: DialectCaps;
  readonly mode: 'postgres' | 'sqlite';
}): ClassifiedDelta {
  const { declared, catalog, caps, mode } = args;
  const out: MutableClassified = {
    drift: [],
    columnDeltas: [],
    preservedExtras: [],
    retiredExtras: [],
  };
  for (const tableName of Object.keys(declared.tables)) {
    const existing = catalog.tables.get(tableName);
    if (!existing) continue;
    const desired = desiredColumns(declared, tableName);
    classifyExistingColumns({
      tableName,
      existing,
      desired,
      declared,
      caps,
      mode,
      out,
    });
    classifyMissingColumns({ tableName, existing, desired, out });
  }
  return out;
}

function missingUniqueIndexes(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
): readonly IndexDef[] {
  return declared.uniqueIndexes.filter((def) => {
    if (!catalog.tables.has(def[0])) return false;
    const name = fingerprintForIndexDef(def, true);
    return !catalog.indexes.some(
      (ix) =>
        ix.name === name &&
        ix.table === def[0] &&
        ix.invalid !== true &&
        ix.fullUniqueKey === true &&
        ix.columns.length === def.length - 1 &&
        ix.columns.every((column, i) => column === def[i + 1])
    );
  });
}

export function uniqueIndexDriftTables(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
): readonly string[] {
  return [
    ...new Set(missingUniqueIndexes(declared, catalog).map((def) => def[0])),
  ];
}

export function uniqueIndexDrift(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
): DriftError[] {
  return missingUniqueIndexes(declared, catalog).map((def) => ({
    path: `${def[0]}.${def.slice(1).join(',')}`,
    message:
      'unique index is missing or invalid on an existing table (expected a full unique key on the declared columns) — uniqueness can only be introduced with the table, because existing rows and older application versions may violate it',
  }));
}
