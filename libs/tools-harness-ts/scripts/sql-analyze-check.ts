import {
  asArray,
  type Ctx,
  columnRef,
  isNode,
  isNullish,
  isStar,
  type Node,
  type Rel,
} from './sql-analyze-nodes';
import { WALK_LIMIT, WALK_LIMIT_DETAIL } from './sql-analyze-report';
import {
  hasLimit,
  selectItemName,
  sourceColumnName,
} from './sql-analyze-select';
import { singleTable } from './sql-analyze-tables';
import { walkNodes } from './sql-analyze-walk';

export { checkGroup } from './sql-analyze-group';

const LIMIT_OPEN =
  'LIMIT without a total order can return a different row on each engine. Fix: ORDER BY the primary key, usually id, or equality-match every column of a unique key.';
const LIMIT_PARTIAL =
  'LIMIT is not tied to a unique key, so the chosen rows are not stable. Fix: ORDER BY id, or filter with equality on every column of a unique index.';

export function checkJoins(select: Node, ctx: Ctx): void {
  const items = fromJoinItems(select);
  if (items.length < 2) return;
  for (let index = 1; index < items.length; index += 1)
    checkJoinItem(select, items[index], ctx);
}

function fromJoinItems(select: Node): Node[] {
  return asArray(select.from).filter(isNode);
}

function checkJoinItem(select: Node, item: Node | undefined, ctx: Ctx): void {
  if (item === undefined) return;
  const join = typeof item.join === 'string' ? item.join : '';
  if (join === '') {
    reportComma(select, ctx);
    return;
  }
  if (/cross/i.test(join)) return;
  if (isNullish(item.on) && isNullish(item.using)) {
    ctx.report.add(
      'sql-missing-join',
      `${join} has no ON or USING predicate. Fix: add ON with the key equality, or write CROSS JOIN when a product is intentional.`
    );
  }
}

function reportComma(select: Node, ctx: Ctx): void {
  if (crossEquality(select.where, ctx)) return;
  ctx.report.add(
    'sql-cartesian',
    'Comma FROM has no equality between the tables. Fix: write an explicit JOIN ... ON, or add a predicate that equates a column from each side.'
  );
}

function crossEquality(where: unknown, ctx: Ctx): boolean {
  const found = { value: false };
  walkNodes(where, (node) => noteCross(node, found), ctx.report);
  return found.value;
}

function noteCross(node: Node, found: { value: boolean }): boolean {
  if (node.type !== 'binary_expr' || node.operator !== '=') return true;
  const left = isNode(node.left) ? columnRef(node.left) : null;
  const right = isNode(node.right) ? columnRef(node.right) : null;
  if (equatedTables(left, right)) found.value = true;
  return true;
}

function equatedTables(
  left: { table: string | null; name: string } | null,
  right: { table: string | null; name: string } | null
): boolean {
  if (left === null || right === null) return false;
  if (left.table === null || right.table === null) return false;
  return left.table !== right.table;
}

export function checkLimit(
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (skipLimit(select, relations, ctx)) return;
  const bounds = new Set<string>();
  if (!collectBounds(select.where, bounds)) {
    ctx.report.add('sql-unsupported', WALK_LIMIT_DETAIL);
    return;
  }
  if (!limitIsTotal(select, relations, bounds))
    ctx.report.add('sql-unordered-limit', limitMessage(relations));
}

function skipLimit(select: Node, relations: readonly Rel[], ctx: Ctx): boolean {
  if (ctx.engine || !hasLimit(select)) return true;
  if (constantProjection(select)) return true;
  return ctx.fixture && openRelation(relations);
}

function openRelation(relations: readonly Rel[]): boolean {
  return relations.some((relation) => relation.columns === null);
}

function limitMessage(relations: readonly Rel[]): string {
  const keyed = keyedRelations(relations);
  if (keyed.length === 0 || keyed.length !== relations.length)
    return LIMIT_OPEN;
  return LIMIT_PARTIAL;
}

function keyedRelations(relations: readonly Rel[]): Rel[] {
  return relations.filter((relation) => relation.uniqueKeys.length > 0);
}

function limitIsTotal(
  select: Node,
  relations: readonly Rel[],
  bounds: ReadonlySet<string>
): boolean {
  const keyed = keyedRelations(relations);
  if (keyed.length === 0 || keyed.length !== relations.length) return false;
  const ordered = orderedNames(select);
  return keyed.every((relation) => keyCovered(relation, bounds, ordered));
}

function orderedNames(select: Node): Set<string> {
  const ordered = new Set<string>();
  for (const item of asArray(select.orderby)) addOrdered(ordered, item);
  return ordered;
}

function addOrdered(ordered: Set<string>, item: unknown): void {
  if (!isNode(item)) return;
  const expr = isNode(item.expr) ? item.expr : item;
  const ref = columnRef(expr);
  if (ref === null) return;
  ordered.add(ref.table === null ? ref.name : `${ref.table}.${ref.name}`);
  ordered.add(ref.name);
}

function keyCovered(
  relation: Rel,
  bounds: ReadonlySet<string>,
  ordered: ReadonlySet<string>
): boolean {
  return relation.uniqueKeys.some((key) =>
    key.every((column) => columnBound(relation.alias, column, bounds, ordered))
  );
}

function columnBound(
  alias: string,
  column: string,
  bounds: ReadonlySet<string>,
  ordered: ReadonlySet<string>
): boolean {
  const qualified = `${alias}.${column}`;
  if (bounds.has(qualified) || bounds.has(column)) return true;
  return ordered.has(qualified) || ordered.has(column);
}

function constantProjection(select: Node): boolean {
  const columns = asArray(select.columns);
  if (columns.length === 0) return false;
  return columns.every((column) => constantExpr(columnExpr(column)));
}

function columnExpr(column: unknown): unknown {
  if (isNode(column) && isNode(column.expr)) return column.expr;
  return column;
}

function constantExpr(expr: unknown): boolean {
  if (!isNode(expr)) return false;
  return (
    expr.type === 'number' ||
    expr.type === 'single_quote_string' ||
    expr.type === 'bool' ||
    expr.type === 'null'
  );
}

function collectBounds(expr: unknown, bounds: Set<string>): boolean {
  const pending: unknown[] = [expr];
  for (let steps = 0; steps < WALK_LIMIT; steps += 1) {
    if (pending.length === 0) return true;
    const current = pending.pop();
    if (!isNode(current)) continue;
    foldBound(current, pending, bounds);
  }
  return pending.length === 0;
}

function foldBound(
  expr: Node,
  pending: unknown[],
  bounds: Set<string>
): boolean {
  const operator = binaryOperator(expr);
  if (operator === 'AND') {
    pending.push(expr.right, expr.left);
    return true;
  }
  if (operator === 'OR') return true;
  if (operator === null) return true;
  noteBound(expr, operator, bounds);
  return true;
}

function binaryOperator(expr: Node): string | null {
  if (expr.type !== 'binary_expr') return null;
  return String(expr.operator).toUpperCase();
}

function noteBound(expr: Node, operator: string, bounds: Set<string>): void {
  if (operator !== '=' && operator !== 'IS') return;
  const left = isNode(expr.left) ? expr.left : null;
  const right = isNode(expr.right) ? expr.right : null;
  if (left === null || right === null) return;
  const column = columnRef(left) ?? columnRef(right);
  const other = columnRef(left) !== null ? right : left;
  if (!boundColumn(column, other, operator)) return;
  rememberBound(bounds, column);
}

function boundColumn(
  column: { table: string | null; name: string } | null,
  other: Node,
  operator: string
): column is { table: string | null; name: string } {
  if (column === null || column.name === '*') return false;
  if (columnRef(other) !== null) return false;
  if (operator === 'IS' && other.type !== 'null') return false;
  return true;
}

function rememberBound(
  bounds: Set<string>,
  column: { table: string | null; name: string }
): void {
  bounds.add(
    column.table === null ? column.name : `${column.table}.${column.name}`
  );
  bounds.add(column.name);
}

export function checkDistinct(
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (ctx.engine || !isDistinct(select)) return;
  if (relations.length !== 1) return;
  const relation = relations[0];
  if (relation === undefined || !hasIdKey(relation)) return;
  if (!selectedNames(select).has('id')) return;
  ctx.report.add(
    'sql-redundant-distinct',
    'DISTINCT is redundant because id is a primary key of the only table. Fix: remove DISTINCT.'
  );
}

function isDistinct(select: Node): boolean {
  return isNode(select.distinct) && select.distinct.type === 'DISTINCT';
}

function hasIdKey(relation: Rel): boolean {
  return relation.uniqueKeys.some((key) => key.length === 1 && key[0] === 'id');
}

function selectedNames(select: Node): Set<string> {
  const names = new Set<string>();
  for (const column of asArray(select.columns)) addSelected(names, column);
  return names;
}

function addSelected(names: Set<string>, column: unknown): void {
  if (!isNode(column)) return;
  const expr = isNode(column.expr) ? column.expr : column;
  const ref = columnRef(expr);
  if (ref !== null) names.add(ref.name);
}

export function checkUnion(
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (ctx.engine) return;
  const pair = unionPair(select);
  if (pair === null || !sameProjection(select, pair.right)) return;
  reportUnion(pair, select, relations, ctx);
}

type UnionPair = {
  readonly op: string;
  readonly table: string;
  readonly right: Node;
};

function unionPair(select: Node): UnionPair | null {
  const op =
    typeof select.set_op === 'string' ? select.set_op.toLowerCase() : '';
  if (op === '' || !isNode(select._next) || isNode(select._next._next))
    return null;
  if (!simpleSelect(select) || !simpleSelect(select._next)) return null;
  const table = sharedTable(select, select._next);
  if (table === null) return null;
  return { op, table, right: select._next };
}

function simpleSelect(select: Node): boolean {
  if (!isNullish(select.with) || hasLimit(select)) return false;
  if (!isNullish(select.orderby) || !isNullish(select.groupby)) return false;
  if (isDistinct(select)) return false;
  return fromJoinItems(select).length === 1;
}

function sharedTable(left: Node, right: Node): string | null {
  const leftTable = singleTable(left);
  const rightTable = singleTable(right);
  if (leftTable === null || leftTable !== rightTable) return null;
  return leftTable;
}

function reportUnion(
  pair: UnionPair,
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (pair.op === 'union') {
    if (differentColumns(select.where, pair.right.where)) return;
    reportSameUnion(pair.table, select, relations, ctx);
    return;
  }
  if (pair.op === 'union all' && disjoint(select.where, pair.right.where)) {
    ctx.report.add(
      'sql-union-or',
      `UNION ALL branches on ${pair.table} are disjoint, so they match one SELECT with OR. Fix: combine the predicates with OR.`
    );
  }
}

function reportSameUnion(
  table: string,
  select: Node,
  relations: readonly Rel[],
  ctx: Ctx
): void {
  if (!uniqueProjection(select, relations)) return;
  ctx.report.add(
    'sql-union-or',
    `UNION of ${table} with itself is redundant because the selected columns include a unique key. Fix: combine the predicates with OR in one SELECT.`
  );
}

function uniqueProjection(select: Node, relations: readonly Rel[]): boolean {
  const relation = relations.length === 1 ? relations[0] : undefined;
  if (relation === undefined || relation.uniqueKeys.length === 0) return false;
  const columns = asArray(select.columns);
  if (columns.length === 1 && isStar(columns[0])) return true;
  const names = new Set(columns.map(sourceColumnName).filter(named));
  return relation.uniqueKeys.some((key) =>
    key.every((column) => names.has(column))
  );
}

function named(name: string | null): name is string {
  return name !== null;
}

function sameProjection(left: Node, right: Node): boolean {
  const leftColumns = asArray(left.columns);
  const rightColumns = asArray(right.columns);
  if (starPair(leftColumns, rightColumns)) return true;
  return sameNames(leftColumns, rightColumns);
}

function starPair(
  left: readonly unknown[],
  right: readonly unknown[]
): boolean {
  return (
    left.length === 1 &&
    right.length === 1 &&
    isStar(left[0]) &&
    isStar(right[0])
  );
}

function sameNames(
  left: readonly unknown[],
  right: readonly unknown[]
): boolean {
  const leftNames = left.map(selectItemName);
  const rightNames = right.map(selectItemName);
  if (leftNames.length !== rightNames.length || leftNames.includes(null))
    return false;
  return leftNames.every((name, index) => name === rightNames[index]);
}

type Pred = { column: string; kind: 'eq' | 'null' | 'not-null'; value: string };

function differentColumns(left: unknown, right: unknown): boolean {
  const a = lonePredicate(left);
  const b = lonePredicate(right);
  return a !== null && b !== null && a.column !== b.column;
}

function disjoint(left: unknown, right: unknown): boolean {
  const a = lonePredicate(left);
  const b = lonePredicate(right);
  if (a === null || b === null || a.column !== b.column) return false;
  if (oppositeNull(a.kind, b.kind)) return true;
  return a.kind === 'eq' && b.kind === 'eq' && a.value !== b.value;
}

function oppositeNull(left: Pred['kind'], right: Pred['kind']): boolean {
  if (left === 'null' && right === 'not-null') return true;
  return left === 'not-null' && right === 'null';
}

function lonePredicate(expr: unknown): Pred | null {
  if (!isNode(expr) || expr.type !== 'binary_expr') return null;
  const sides = binarySides(expr);
  if (sides === null) return null;
  return predicateOf(String(expr.operator).toUpperCase(), sides);
}

function binarySides(expr: Node): { column: string; right: Node } | null {
  const left = isNode(expr.left) ? expr.left : null;
  const right = isNode(expr.right) ? expr.right : null;
  if (left === null || right === null) return null;
  const column = columnRef(left);
  if (column === null) return null;
  return { column: column.name, right };
}

function predicateOf(
  operator: string,
  sides: { column: string; right: Node }
): Pred | null {
  const eq = equalityPred(operator, sides);
  if (eq !== null) return eq;
  if (operator === 'IS' && sides.right.type === 'null')
    return { column: sides.column, kind: 'null', value: '' };
  if (operator === 'IS NOT' && sides.right.type === 'null')
    return { column: sides.column, kind: 'not-null', value: '' };
  return null;
}

function equalityPred(
  operator: string,
  sides: { column: string; right: Node }
): Pred | null {
  if (operator !== '=') return null;
  if (!eqLiteral(sides.right)) return null;
  return { column: sides.column, kind: 'eq', value: boundValue(sides.right) };
}

function eqLiteral(node: Node): boolean {
  if (node.type === 'var' && node.prefix === '$') return true;
  return (
    node.type === 'single_quote_string' ||
    node.type === 'number' ||
    node.type === 'bool'
  );
}

function boundValue(node: Node): string {
  if (node.type === 'var' && node.prefix === '$')
    return `$${String(node.name)}`;
  return String(node.value);
}
