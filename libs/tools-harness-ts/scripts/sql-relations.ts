import {
  asArray,
  columnRef,
  expressionOf,
  fromItems,
  functionName,
  walkNodes,
} from './sql-ast';
import type { SqlTable } from './sql-catalog';
import {
  chainOf,
  hasLimit,
  isDistinct,
  isStar,
  selectItemName,
  setOperator,
  subqueryOf,
  tableName,
} from './sql-clauses';
import { isNode, type Node } from './sql-parse';

export type Columns = ReadonlyMap<string, string>;

export type Keys = readonly (readonly string[])[];

export type Rel = {
  readonly alias: string;
  readonly columns: Columns | null;
  readonly retired: ReadonlySet<string>;
  readonly uniqueKeys: Keys;
  readonly single: boolean;
  readonly interpolated?: boolean;
};

export type CteShape = {
  readonly columns: Columns | null;
  readonly uniqueKeys: Keys;
};

export type Report = {
  add(rule: string, detail: string): void;
};

export type Ctx = {
  readonly catalog: ReadonlyMap<string, SqlTable>;
  readonly ctes: ReadonlyMap<string, CteShape>;
  readonly report: Report;
  readonly engine: boolean;
  readonly fixture: boolean;
};

export type Scope = {
  readonly local: readonly Rel[];
  readonly outer: readonly Rel[];
};

const DEPTH_LIMIT = 16;
const AGGREGATES = new Set(['count', 'sum', 'min', 'max', 'avg', 'total']);

export function emptyRel(alias: string): Rel {
  return {
    alias,
    columns: null,
    retired: new Set(),
    uniqueKeys: [],
    single: false,
  };
}

function lowerKeys(keys: Keys): string[][] {
  return keys.map((key) => key.map((column) => column.toLowerCase()));
}

export function aliasOf(item: Node): string | null {
  const alias = item['as'];
  return typeof alias === 'string' && alias !== '' ? alias.toLowerCase() : null;
}

function catalogRel(alias: string, table: SqlTable): Rel {
  const columns = new Map(
    [...table.columns].map(([name, type]) => [name.toLowerCase(), type])
  );
  return {
    alias,
    columns,
    retired: new Set(
      [...table.retired.keys()].map((name) => name.toLowerCase())
    ),
    uniqueKeys: lowerKeys(table.uniqueKeys),
    single: false,
  };
}

function isBound(item: Node): boolean {
  const source = item['expr'];
  if (!isNode(source)) return false;
  const [only, ...rest] = asArray(source['expr']);
  return rest.length === 0 && isNode(only) && only['type'] === 'var';
}

export function tableRel(item: Node, ctx: Ctx): Rel {
  const alias = aliasOf(item);
  const table = tableName(item);
  if (table === null)
    return { ...emptyRel(alias ?? 'source'), interpolated: isBound(item) };
  const cte = ctx.ctes.get(table);
  if (cte !== undefined) return { ...emptyRel(alias ?? table), ...cte };
  const known = ctx.catalog.get(table);
  if (known !== undefined) return catalogRel(alias ?? table, known);
  if (!ctx.engine && !ctx.fixture) {
    ctx.report.add(
      'sql-unknown-table',
      `Table ${table} is not in the authoritative schema. Fix: use a defineTable name, or add the table to the schema before querying it.`
    );
  }
  return emptyRel(alias ?? table);
}

function starColumns(relations: readonly Rel[]): Columns | null {
  const only = relations.length === 1 ? relations[0] : undefined;
  return only?.columns ?? null;
}

export function projection(
  select: Node,
  relations: readonly Rel[]
): Columns | null {
  const columns = asArray(select['columns']);
  if (columns.length === 1 && isStar(columns[0])) return starColumns(relations);
  const projected = new Map<string, string>();
  for (const column of columns) {
    if (isStar(column)) return null;
    const name = selectItemName(column);
    if (name === null) return null;
    projected.set(name, 'unknown');
  }
  return projected;
}

export function outputNames(select: Node): string[] | null {
  const names = asArray(select['columns']).map((column) =>
    isStar(column) ? null : selectItemName(column)
  );
  const known = names.flatMap((name) => name ?? []);
  return known.length === names.length ? known : null;
}

function directKeys(select: Node, relations: readonly Rel[]): Keys {
  const relation = relations.length === 1 ? relations[0] : undefined;
  if (relation === undefined) return [];
  const columns = asArray(select['columns']);
  if (columns.length === 1 && isStar(columns[0])) return relation.uniqueKeys;
  const outputOf = new Map<string, string>();
  for (const column of columns) {
    const ref = columnRef(expressionOf(column));
    const output = selectItemName(column);
    if (ref !== null && output !== null) outputOf.set(ref.name, output);
  }
  return relation.uniqueKeys
    .filter((key) => key.every((column) => outputOf.has(column)))
    .map((key) => key.map((column) => outputOf.get(column) ?? column));
}

type Base = {
  readonly table: string;
  readonly columns: string;
};

function baseOf(select: Node): Base | null {
  let current = select;
  for (let depth = 0; depth < DEPTH_LIMIT; depth++) {
    const items = fromItems(current['from']);
    const [only] = items;
    if (only === undefined || items.length !== 1) return null;
    const inner = subqueryOf(only['expr']);
    if (inner === null) {
      const table = tableName(only);
      const names = outputNames(select);
      if (table === null || names === null) return null;
      return { table, columns: names.join(',') };
    }
    current = inner;
  }
  return null;
}

export function sameBase(chain: readonly Node[]): Base | null {
  const bases = chain.map(baseOf);
  const [first] = bases;
  if (first === undefined || first === null) return null;
  const same = bases.every(
    (base) => base?.table === first.table && base.columns === first.columns
  );
  return same ? first : null;
}

function unionKeys(chain: readonly Node[], direct: Keys): Keys {
  const distinct = chain
    .slice(0, -1)
    .every((select) => setOperator(select) === 'union');
  if (!distinct) return [];
  const [first] = chain;
  const names = first === undefined ? null : outputNames(first);
  const whole = names === null ? [] : [names];
  return sameBase(chain) === null ? whole : [...direct, ...whole];
}

export function projectedKeys(select: Node, relations: readonly Rel[]): Keys {
  const direct = directKeys(select, relations);
  const chain = chainOf(select);
  if (chain.length > 1) return unionKeys(chain, direct);
  const names = isDistinct(select) ? outputNames(select) : null;
  return names === null ? direct : [...direct, names];
}

export function isAggregate(node: Node): boolean {
  if (node['type'] === 'aggr_func') return true;
  const name = node['type'] === 'function' ? functionName(node) : null;
  return name !== null && AGGREGATES.has(name);
}

function aggregated(select: Node): boolean {
  let found = false;
  walkNodes(
    select['columns'],
    (node) => {
      if (isAggregate(node)) found = true;
    },
    (node) => (node['ast'] === undefined ? Object.values(node) : [])
  );
  return found;
}

export function singleRowShape(select: Node): boolean {
  if (isNode(select['_next'])) return false;
  if (fromItems(select['from']).length === 0) return true;
  return select['groupby'] == null && aggregated(select);
}

function limitedToOne(select: Node): boolean {
  if (isNode(select['_next']) || !hasLimit(select)) return false;
  const limit = select['limit'];
  const [first] = isNode(limit) ? asArray(limit['value']) : [];
  return isNode(first) && first['value'] === 1;
}

export function derivedRel(
  alias: string | null,
  select: Node,
  inner: readonly Rel[]
): Rel {
  return {
    alias: alias ?? 'subquery',
    columns: projection(select, inner),
    retired: new Set(),
    uniqueKeys: projectedKeys(select, inner),
    single: limitedToOne(select) || singleRowShape(select),
  };
}
