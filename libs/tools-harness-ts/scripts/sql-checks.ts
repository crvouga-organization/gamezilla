import {
  asArray,
  columnRef,
  expressionOf,
  fromItems,
  isBinary,
  operatorOf,
  walkNodes,
} from './sql-ast';
import {
  chainOf,
  hasLimit,
  isDistinct,
  isStar,
  joinKind,
  selectItemName,
  setOperator,
  tableName,
} from './sql-clauses';
import { isPortableFunction } from './sql-expressions';
import { isNode, type Node } from './sql-parse';
import type { Ctx, Rel } from './sql-relations';

function crossEquality(where: unknown): boolean {
  let found = false;
  walkNodes(where, (node) => {
    if (node['type'] !== 'binary_expr' || node['operator'] !== '=') return;
    const left = columnRef(node['left'])?.table ?? null;
    const right = columnRef(node['right'])?.table ?? null;
    if (left !== null && right !== null && left !== right) found = true;
  });
  return found;
}

function checkJoin(select: Node, item: Node, ctx: Ctx): void {
  const join = joinKind(item);
  if (join === '') {
    if (crossEquality(select['where'])) return;
    ctx.report.add(
      'sql-cartesian',
      'Comma FROM has no equality between the tables. Fix: write an explicit JOIN ... ON, or add a predicate that equates a column from each side.'
    );
    return;
  }
  if (/cross/i.test(join)) return;
  if (item['on'] != null || item['using'] != null) return;
  ctx.report.add(
    'sql-missing-join',
    `${join} has no ON or USING predicate. Fix: add ON with the key equality, or write CROSS JOIN when a product is intentional.`
  );
}

export function checkJoins(select: Node, ctx: Ctx): void {
  for (const item of fromItems(select['from']).slice(1))
    checkJoin(select, item, ctx);
}

function selectedNames(select: Node): Set<string> {
  return new Set(
    asArray(select['columns']).flatMap(
      (column) => columnRef(expressionOf(column))?.name ?? []
    )
  );
}

export function checkDistinct(
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (ctx.engine || !isDistinct(select) || relations.length !== 1) return;
  const identified = relations[0]?.uniqueKeys.some(
    (key) => key.length === 1 && key[0] === 'id'
  );
  if (identified !== true || !selectedNames(select).has('id')) return;
  ctx.report.add(
    'sql-redundant-distinct',
    'DISTINCT is redundant because id is a primary key of the only table. Fix: remove DISTINCT.'
  );
}

const CONSTANTS = new Set([
  'number',
  'single_quote_string',
  'double_quote_string',
  'null',
  'bool',
  'star',
]);
const COMPOSITES = new Set(['expr', 'binary_expr', 'unary_expr', 'cast']);

type Grouping = {
  readonly bare: string[];
  aggregate: boolean;
  unproven: boolean;
};

type Item = { readonly value: unknown; readonly aggregated: boolean };

function portableCall(node: Node): boolean {
  if (node['type'] !== 'function') return false;
  const name = node['name'];
  if (!isNode(name)) return false;
  const parts = asArray(name['name']);
  const last = parts.at(-1);
  return (
    isNode(last) && isPortableFunction(String(last['value']).toLowerCase())
  );
}

function operands(node: Node, aggregated: boolean): Item[] {
  if (node['type'] === 'aggr_func')
    return [{ value: node['args'], aggregated: true }];
  if (portableCall(node)) return [{ value: node['args'], aggregated }];
  if (!COMPOSITES.has(String(node['type']))) return [];
  return Object.values(node).map((value) => ({ value, aggregated }));
}

function noteColumn(name: string, aggregated: boolean, found: Grouping): void {
  if (!aggregated && name !== '*') found.bare.push(name);
}

function inspect(item: Item, found: Grouping): Item[] {
  const { value, aggregated } = item;
  if (Array.isArray(value))
    return value.map((child) => ({ value: child, aggregated }));
  if (!isNode(value) || value['type'] === 'select') return [];
  if (value['type'] === 'aggr_func') found.aggregate = true;
  const ref = columnRef(value);
  if (ref !== null) {
    noteColumn(ref.name, aggregated, found);
    return [];
  }
  if (CONSTANTS.has(String(value['type']))) return [];
  if (value['type'] === 'function' && !portableCall(value))
    found.unproven = true;
  return operands(value, aggregated);
}

const GROUP_LIMIT = 100_000;

function grouping(select: Node, grouped: boolean): Grouping {
  const found: Grouping = { bare: [], aggregate: false, unproven: false };
  const pending: Item[] = [];
  for (const column of asArray(select['columns']).toReversed()) {
    if (isStar(column) && grouped) found.unproven = true;
    else pending.push({ value: column, aggregated: false });
  }
  for (let step = 0; step < GROUP_LIMIT; step++) {
    const item = pending.pop();
    if (item === undefined) break;
    pending.push(...inspect(item, found).toReversed());
  }
  return found;
}

function groupNames(groupby: unknown): Set<string> | null {
  if (groupby == null) return null;
  const columns =
    isNode(groupby) && Array.isArray(groupby['columns'])
      ? groupby['columns']
      : asArray(groupby);
  return new Set(
    columns.flatMap((column: unknown) => columnRef(column)?.name ?? [])
  );
}

function checkUngrouped(found: Grouping, ctx: Ctx): void {
  if (!found.aggregate || found.bare.length === 0) return;
  ctx.report.add(
    'sql-group-by',
    `Selected column ${found.bare[0] ?? 'value'} is not aggregated. Fix: wrap it in an aggregate or add it to GROUP BY.`
  );
}

export function checkGroup(select: Node, ctx: Ctx): void {
  const grouped = groupNames(select['groupby']);
  const found = grouping(select, grouped !== null);
  if (grouped === null) {
    checkUngrouped(found, ctx);
    return;
  }
  for (const name of found.bare) {
    if (grouped.has(name)) continue;
    ctx.report.add(
      'sql-group-by',
      `Selected column ${name} is not in GROUP BY. Fix: add ${name} to GROUP BY or wrap it in an aggregate. Functional dependency is not portable.`
    );
  }
  if (!found.unproven) return;
  ctx.report.add(
    'sql-group-unproven',
    'GROUP BY could not be checked for every selected expression. Fix: select plain columns or aggregates, and list every bare column in GROUP BY.'
  );
}

function simpleSelect(select: Node): boolean {
  return (
    select['with'] == null &&
    !hasLimit(select) &&
    select['orderby'] == null &&
    select['groupby'] == null &&
    !isDistinct(select) &&
    fromItems(select['from']).length === 1
  );
}

function singleTable(select: Node): string | null {
  const item = fromItems(select['from'])[0];
  if (item === undefined || item['join'] != null) return null;
  return tableName(item);
}

function uniqueProjection(select: Node, relations: readonly Rel[]): boolean {
  const relation = relations.length === 1 ? relations[0] : undefined;
  if (relation === undefined || relation.uniqueKeys.length === 0) return false;
  const columns = asArray(select['columns']);
  if (columns.length === 1 && isStar(columns[0])) return true;
  const names = new Set(
    columns.map((column) => columnRef(expressionOf(column))?.name)
  );
  return relation.uniqueKeys.some((key) =>
    key.every((column) => names.has(column))
  );
}

function projected(column: unknown): string {
  const expr = expressionOf(column);
  const source = columnRef(expr)?.name ?? JSON.stringify(expr);
  return `${source} as ${selectItemName(column) ?? ''}`;
}

function sameProjection(left: Node, right: Node): boolean {
  const leftColumns = asArray(left['columns']).map(projected);
  const rightColumns = asArray(right['columns']).map(projected);
  if (leftColumns.length !== rightColumns.length) return false;
  return leftColumns.every((column, index) => column === rightColumns[index]);
}

type Predicate = {
  readonly column: string;
  readonly kind: 'eq' | 'null' | 'not-null';
  readonly value: string;
};

const LITERALS = new Set(['single_quote_string', 'number', 'bool']);
const NULL_KINDS: ReadonlyMap<string, Predicate['kind']> = new Map([
  ['IS', 'null'],
  ['IS NOT', 'not-null'],
]);

function lonePredicate(expr: unknown): Predicate | null {
  if (!isBinary(expr)) return null;
  const column = columnRef(expr['left'])?.name;
  const right = expr['right'];
  if (column === undefined || !isNode(right)) return null;
  const operator = operatorOf(expr);
  if (operator === '=' && LITERALS.has(String(right['type'])))
    return { column, kind: 'eq', value: String(right['value']) };
  const kind = NULL_KINDS.get(operator);
  if (kind === undefined || right['type'] !== 'null') return null;
  return { column, kind, value: '' };
}

function disjoint(left: unknown, right: unknown): boolean {
  const a = lonePredicate(left);
  const b = lonePredicate(right);
  if (a === null || b === null || a.column !== b.column) return false;
  if (a.kind === 'eq' || b.kind === 'eq')
    return a.kind === b.kind && a.value !== b.value;
  return a.kind !== b.kind;
}

type UnionPair = {
  readonly left: Node;
  readonly right: Node;
  readonly table: string;
};

function unionPair(select: Node): UnionPair | null {
  const chain = chainOf(select);
  const [left, right] = chain;
  if (chain.length !== 2 || left === undefined || right === undefined)
    return null;
  if (!simpleSelect(left) || !simpleSelect(right)) return null;
  const table = singleTable(left);
  if (table === null || table !== singleTable(right)) return null;
  return sameProjection(left, right) ? { left, right, table } : null;
}

export function checkUnion(
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  const pair = ctx.engine ? null : unionPair(select);
  if (pair === null) return;
  const operator = setOperator(select);
  if (operator === 'union' && uniqueProjection(select, relations)) {
    ctx.report.add(
      'sql-union-or',
      `UNION of ${pair.table} with itself is redundant because the selected columns include a unique key. Fix: combine the predicates with OR in one SELECT.`
    );
    return;
  }
  if (operator !== 'union all') return;
  if (!disjoint(pair.left['where'], pair.right['where'])) return;
  ctx.report.add(
    'sql-union-or',
    `UNION ALL branches on ${pair.table} are disjoint, so they match one SELECT with OR. Fix: combine the predicates with OR.`
  );
}
