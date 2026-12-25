import type { ChainVersion } from '@pkgs/db-schema-root-harness-ts/schema-chain';
import type { Findings } from './kept-contracts';
import { breakRule, noFindings } from './kept-contracts';

const MANAGED_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
] as const;

export type IndexFacts = {
  readonly name: string;
  readonly table: string;
  readonly columns: string;
  readonly unique: boolean;
  readonly valid: boolean;
};

export type RowFacts = Readonly<Record<string, string | number | null>>;

export type StoredSchema = {
  readonly columns: ReadonlyMap<string, string>;
  readonly indexes: readonly IndexFacts[];
  readonly rows: ReadonlyMap<string, RowFacts>;
};

export type SchemaRule =
  | 'completed-has-declared'
  | 'nothing-is-lost'
  | 'rows-survive'
  | 'earlier-rows-are-filled'
  | 'live-versions-work'
  | 'known-reason'
  | 'second-run-changes-nothing'
  | 'can-be-finished';

type KnownRow = {
  readonly facts: RowFacts;
  readonly acknowledged: boolean;
};

export type SchemaLedger = {
  readonly chain: readonly ChainVersion[];
  readonly started: Set<number>;
  readonly completed: Set<number>;
  readonly written: Map<string, KnownRow>;
  readonly withoutColumn: Map<string, readonly string[]>;
  readonly working: Map<string, string>;
  readonly findings: Findings<SchemaRule>;
  seen: StoredSchema | null;
};

export function openSchemaLedger(chain: readonly ChainVersion[]): SchemaLedger {
  return {
    chain,
    started: new Set(),
    completed: new Set(),
    written: new Map(),
    withoutColumn: new Map(),
    working: new Map(),
    findings: noFindings(),
    seen: null,
  };
}

export function breakSchemaRule(
  { findings }: SchemaLedger,
  rule: SchemaRule,
  evidence: string
): void {
  breakRule(findings, rule, evidence);
}

function judgeDeclared(
  ledger: SchemaLedger,
  version: number,
  stored: StoredSchema
): void {
  const missing = (what: string): void =>
    breakSchemaRule(
      ledger,
      'completed-has-declared',
      `version ${String(version)} was completed without ${what}`
    );
  for (const table of ledger.chain[version]?.tables ?? []) {
    const columns = [
      ...MANAGED_COLUMNS,
      ...table.columns.map(({ name }) => name),
    ];
    for (const column of columns)
      if (!stored.columns.has(`${table.name}.${column}`))
        missing(`${table.name}.${column}`);
    const hasIndex = (column: string, unique: boolean): boolean =>
      stored.indexes.some(
        (index) =>
          index.table === table.name &&
          index.columns === column &&
          index.unique === unique &&
          index.valid
      );
    for (const column of table.indexes)
      if (!hasIndex(column, false))
        missing(`an index on ${table.name}.${column}`);
    for (const column of table.uniques)
      if (!hasIndex(column, true))
        missing(`a unique index on ${table.name}.${column}`);
  }
}

export function rememberWorking(
  { working }: SchemaLedger,
  indexes: readonly IndexFacts[]
): void {
  for (const { name, table, columns, valid } of indexes)
    if (valid) working.set(name, `${table} (${columns})`);
}

function judgeGrowth(ledger: SchemaLedger, stored: StoredSchema): void {
  const lost = (what: string): void =>
    breakSchemaRule(ledger, 'nothing-is-lost', what);
  for (const [column, type] of ledger.seen?.columns ?? []) {
    const now = stored.columns.get(column);
    if (now === undefined) lost(`column ${column} is gone`);
    else if (now !== type) lost(`column ${column} was ${type}, now ${now}`);
  }
  const valid = new Set(
    stored.indexes.flatMap(({ name, valid }) => (valid ? [name] : []))
  );
  for (const [name, where] of ledger.working)
    if (!valid.has(name)) lost(`index ${name} on ${where} is gone`);
}

function judgeRows(ledger: SchemaLedger, { rows }: StoredSchema): void {
  for (const [id, { facts, acknowledged }] of ledger.written) {
    const row = rows.get(id);
    if (row === undefined) {
      if (acknowledged)
        breakSchemaRule(ledger, 'rows-survive', `${id} is gone`);
      continue;
    }
    for (const [column, value] of Object.entries(facts))
      if (String(row[column]) !== String(value))
        breakSchemaRule(
          ledger,
          'rows-survive',
          `${id}.${column} was written as ${String(value)}, now ${String(row[column])}`
        );
  }
}

function columnsWithAValue({ chain }: SchemaLedger): ReadonlySet<string> {
  return new Set(
    chain.flatMap(({ tables: [table] }) =>
      (table?.columns ?? []).flatMap(({ name, backfilled }) =>
        backfilled ? [name] : []
      )
    )
  );
}

function wasRetired({ chain, started }: SchemaLedger, column: string): boolean {
  return [...started].some((version) =>
    chain[version]?.tables[0]?.retired.some(({ name }) => name === column)
  );
}

function judgeFilled(
  ledger: SchemaLedger,
  { columns, rows }: StoredSchema
): void {
  const { written, withoutColumn } = ledger;
  for (const column of columnsWithAValue(ledger)) {
    if (!columns.has(`w.${column}`)) {
      withoutColumn.set(
        column,
        [...written].flatMap(([id, row]) => (row.acknowledged ? [id] : []))
      );
      continue;
    }
    if (wasRetired(ledger, column)) continue;
    for (const id of withoutColumn.get(column) ?? [])
      if (rows.get(id)?.[column] === null)
        breakSchemaRule(
          ledger,
          'earlier-rows-are-filled',
          `${id} was there before ${column} was added and has no value in it`
        );
  }
}

export function judgeSchema(ledger: SchemaLedger, stored: StoredSchema): void {
  for (const version of ledger.completed)
    judgeDeclared(ledger, version, stored);
  judgeGrowth(ledger, stored);
  judgeRows(ledger, stored);
  judgeFilled(ledger, stored);
  rememberWorking(ledger, stored.indexes);
  ledger.seen = stored;
}

export function sameShape(left: StoredSchema, right: StoredSchema): boolean {
  const shapeOf = ({ columns, indexes }: StoredSchema): string =>
    JSON.stringify([
      [...columns].sort(),
      indexes.map((index) => JSON.stringify(index)).sort(),
    ]);
  return shapeOf(left) === shapeOf(right);
}
