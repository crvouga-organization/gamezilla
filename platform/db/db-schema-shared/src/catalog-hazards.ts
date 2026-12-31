import {
  asPackageIndexName,
  fingerprintForIndexDef,
  fingerprintForPartialIndexDef,
} from './index-fingerprint';
import type {
  CatalogHazard,
  CatalogHazardKind,
  DriftError,
  IntrospectedCatalog,
  IntrospectedIndex,
  ReadonlyDeclaredSchema,
} from './types';

const HAZARD_MEANING: Readonly<Record<CatalogHazardKind, string>> = {
  not_strict:
    'table is not STRICT, so it can store a value of a type the schema does not declare',
  trigger: 'a trigger changes or rejects rows when this table is written',
  check: 'a CHECK constraint can reject rows a supported application writes',
  foreign_key:
    'a foreign key can reject a write or delete rows of this table when another table changes',
  default: 'a column default fills in values no application wrote',
  generated: 'a generated column holds values no application wrote',
  collation: 'a column collation changes which values compare as equal',
  conflict_clause:
    'an ON CONFLICT clause can silently replace or skip rows on a key collision',
  exclusion:
    'an exclusion constraint can reject rows a supported application writes',
  identity: 'an identity column fills in values no application wrote',
  row_security: 'row level security hides or rejects rows',
  rule: 'a rewrite rule changes what a write to this table does',
};

export const REPAIRABLE_DEFAULT_COLUMNS: ReadonlySet<string> = new Set([
  'id',
  'created_at',
  'updated_at',
]);

const REFUSAL =
  'reconcile never creates this and cannot keep older applications working past it; remove it by hand';

function hazardDriftOf(table: string, hazard: CatalogHazard): DriftError {
  return {
    path: hazard.name === undefined ? table : `${table}.${hazard.name}`,
    message: `${HAZARD_MEANING[hazard.kind]} — ${REFUSAL}`,
  };
}

export function catalogHazardDrift(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
): DriftError[] {
  const drift: DriftError[] = [];
  for (const table of Object.keys(declared.tables)) {
    for (const hazard of catalog.tables.get(table)?.hazards ?? []) {
      drift.push(hazardDriftOf(table, hazard));
    }
  }
  return drift;
}

export function catalogHazardTables(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
): readonly string[] {
  return Object.keys(declared.tables).filter(
    (table) => (catalog.tables.get(table)?.hazards ?? []).length > 0
  );
}

type WantedIndex = {
  readonly table: string;
  readonly columns: readonly string[];
  readonly partial: boolean;
};

function wantedPlainIndexes(
  declared: ReadonlyDeclaredSchema
): Map<string, WantedIndex> {
  const wanted = new Map<string, WantedIndex>();
  for (const def of declared.indexes) {
    wanted.set(fingerprintForIndexDef(def, false), {
      table: def[0],
      columns: def.slice(1),
      partial: false,
    });
  }
  for (const def of declared.partialIndexes ?? []) {
    wanted.set(fingerprintForPartialIndexDef(def), {
      table: def.table,
      columns: def.columns,
      partial: true,
    });
  }
  return wanted;
}

function matchesItsName(ix: IntrospectedIndex, want: WantedIndex): boolean {
  return (
    ix.table === want.table &&
    (ix.partial === true) === want.partial &&
    ix.columns.length === want.columns.length &&
    ix.columns.every((column, i) => column === want.columns[i])
  );
}

export function ownedIndexDrift(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
): DriftError[] {
  const wanted = wantedPlainIndexes(declared);
  const declaredTables = new Set(Object.keys(declared.tables));
  const drift: DriftError[] = [];
  for (const ix of catalog.indexes) {
    if (ix.invalid === true) continue;
    if (asPackageIndexName(ix.name) === null || !ix.name.startsWith('ix_'))
      continue;
    if (ix.unique === true && declaredTables.has(ix.table)) {
      drift.push({
        path: `${ix.table}.${ix.name}`,
        message: `index carries a plain index name but enforces uniqueness, so it rejects rows a supported application writes — ${REFUSAL}`,
      });
      continue;
    }
    const want = wanted.get(ix.name);
    if (want === undefined || matchesItsName(ix, want)) continue;
    drift.push({
      path: `${ix.table}.${ix.name}`,
      message: `index does not have the definition its name stands for (expected ${want.partial ? 'a partial' : 'a full'} index on ${want.table} (${want.columns.join(', ')})) — ${REFUSAL}`,
    });
  }
  return drift;
}
