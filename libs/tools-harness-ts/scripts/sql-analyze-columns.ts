import {
  type Ctx,
  columnRef,
  FUNCTIONS,
  functionName,
  isNode,
  type Node,
  type Rel,
  type Scope,
} from './sql-analyze-nodes';

type Status = 'ok' | 'missing' | 'ambiguous' | 'unproven' | 'retired';

type Ref = { table: string | null; name: string };

export function resolveColumn(ref: Ref, scope: Scope, ctx: Ctx): void {
  if (ref.name === '*') {
    reportStar(ref, scope, ctx);
    return;
  }
  const status = columnStatus(ref, scope);
  if (accepted(status, ref, scope, ctx)) return;
  reportColumn(status, ref, ctx);
}

function reportStar(ref: Ref, scope: Scope, ctx: Ctx): void {
  if (ref.table === null || aliasKnown(ref.table, scope)) return;
  ctx.report.add(
    'sql-unknown-column',
    `Alias ${ref.table} is not in FROM. Fix: use an alias that the FROM clause defines.`
  );
}

function aliasKnown(table: string, scope: Scope): boolean {
  return scope.local
    .concat(scope.outer)
    .some((relation) => relation.alias === table);
}

function columnStatus(ref: Ref, scope: Scope): Status {
  if (ref.table === null) return resolveUnqualified(ref.name, scope);
  return lookupQualified(ref.name, ref.table, [...scope.local, ...scope.outer]);
}

function accepted(status: Status, ref: Ref, scope: Scope, ctx: Ctx): boolean {
  if (status === 'ok' || (status === 'unproven' && ctx.engine)) return true;
  if (parameterColumn(status, ref, scope)) return true;
  if (missingAlias(status, ref, scope)) return true;
  if (fixtureBare(status, scope, ctx)) return true;
  if (reportedNamed(status, ref, ctx)) return true;
  return fixtureOpen(status, scope, ctx);
}

function parameterColumn(status: Status, ref: Ref, scope: Scope): boolean {
  if (status !== 'unproven') return false;
  if (ref.table !== null) return namedParameter(ref.table, scope);
  return everyParameter(scope.local.length > 0 ? scope.local : scope.outer);
}

function namedParameter(table: string, scope: Scope): boolean {
  const relation = scope.local
    .concat(scope.outer)
    .find((item) => item.alias === table);
  return relation?.parameter === true;
}

function everyParameter(relations: readonly Rel[]): boolean {
  return (
    relations.length > 0 &&
    relations.every((relation) => relation.parameter === true)
  );
}

function missingAlias(status: Status, ref: Ref, scope: Scope): boolean {
  return (
    status === 'missing' &&
    ref.table === null &&
    scope.aliases?.has(ref.name) === true
  );
}

function fixtureBare(status: Status, scope: Scope, ctx: Ctx): boolean {
  return (
    ctx.fixture &&
    status === 'missing' &&
    scope.local.length === 0 &&
    scope.outer.length === 0
  );
}

function reportedNamed(status: Status, ref: Ref, ctx: Ctx): boolean {
  if (status === 'retired') {
    ctx.report.add(
      'sql-retired-column',
      `Column ${ref.name} is retired. Fix: stop reading it. Tombstones stay in the schema so old rows still sync, but new SQL must not use them.`
    );
    return true;
  }
  if (status === 'ambiguous') {
    ctx.report.add(
      'sql-ambiguous-column',
      `Column ${ref.name} exists on more than one table in this FROM. Fix: qualify it with the table alias.`
    );
    return true;
  }
  return false;
}

function fixtureOpen(status: Status, scope: Scope, ctx: Ctx): boolean {
  if (!ctx.fixture) return false;
  if (status !== 'unproven' && status !== 'missing') return false;
  return scope.local
    .concat(scope.outer)
    .some((relation) => relation.columns === null);
}

function reportColumn(status: Status, ref: Ref, ctx: Ctx): void {
  if (status === 'unproven') {
    ctx.report.add(
      'sql-unproven-column',
      `Column ${ref.name} could not be resolved to one schema column. Fix: qualify it, or list explicit columns instead of SELECT *.`
    );
    return;
  }
  const target = ref.table === null ? ref.name : `${ref.table}.${ref.name}`;
  ctx.report.add(
    'sql-unknown-column',
    `Column ${target} is not in the schema. Fix: use a column from defineTable, including id, created_at, updated_at, and deleted_at.`
  );
}

function resolveUnqualified(name: string, scope: Scope): Status {
  const local = classify(name, scope.local);
  if (settled(local)) return local;
  if (scope.local.length === 0) return classify(name, scope.outer);
  return classify(name, scope.outer) === 'ok' ? 'ok' : 'missing';
}

function settled(status: Status): boolean {
  return (
    status === 'ok' ||
    status === 'ambiguous' ||
    status === 'retired' ||
    status === 'unproven'
  );
}

function lookupQualified(
  name: string,
  table: string,
  relations: readonly Rel[]
): Status {
  const relation = relations.find((item) => item.alias === table);
  if (relation === undefined) return 'missing';
  if (relation.columns === null) return 'unproven';
  if (relation.columns.has(name)) return 'ok';
  if (relation.retired.has(name)) return 'retired';
  return 'missing';
}

function classify(name: string, relations: readonly Rel[]): Status {
  const known = relations.filter(
    (relation) => relation.columns?.has(name) === true
  );
  const unproven = relations.filter((relation) => relation.columns === null);
  const retired = relations.filter(
    (relation) =>
      relation.retired.has(name) && relation.columns?.has(name) !== true
  );
  if (known.length > 1) return 'ambiguous';
  if (known.length === 1 && unproven.length > 0) return 'unproven';
  if (known.length === 1) return 'ok';
  if (unproven.length > 0) return 'unproven';
  if (retired.length > 0) return 'retired';
  return 'missing';
}

export function checkColumnName(
  relation: Rel,
  name: string,
  table: string | null,
  ctx: Ctx
): void {
  resolveColumn(
    { table: table ?? relation.alias, name },
    { local: [relation], outer: [] },
    ctx
  );
}

export function checkBinary(node: Node, scope: Scope, ctx: Ctx): void {
  const operator = String(node.operator).toUpperCase();
  const left = isNode(node.left) ? node.left : null;
  const right = isNode(node.right) ? node.right : null;
  if (left === null || right === null) return;
  reportNullEq(operator, left, right, ctx);
  reportDivision(operator, { left, right }, scope, ctx);
  if (compareOp(operator)) checkCompare(left, right, scope, ctx);
}

function reportNullEq(
  operator: string,
  left: Node,
  right: Node,
  ctx: Ctx
): void {
  if (!equalityOp(operator)) return;
  if (left.type !== 'null' && right.type !== 'null') return;
  ctx.report.add(
    'sql-null-eq',
    `${operator} NULL is never true in SQL. Fix: use IS NULL or IS NOT NULL.`
  );
}

function equalityOp(operator: string): boolean {
  return operator === '=' || operator === '!=' || operator === '<>';
}

function compareOp(operator: string): boolean {
  return '= != <> < > <= >='.split(' ').includes(operator);
}

function reportDivision(
  operator: string,
  sides: { readonly left: Node; readonly right: Node },
  scope: Scope,
  ctx: Ctx
): void {
  if (operator !== '/' || ctx.engine) return;
  if (integerSide(sides.left, scope) !== true) return;
  if (integerSide(sides.right, scope) !== true) return;
  ctx.report.add(
    'sql-integer-division',
    'Dividing two integers yields an integer on SQLite and a numeric value on Postgres. Fix: cast at least one side with CAST(x AS REAL).'
  );
}

function checkCompare(left: Node, right: Node, scope: Scope, ctx: Ctx): void {
  const column = columnTypeOf(left, scope) ?? columnTypeOf(right, scope);
  const literal = literalKind(
    columnTypeOf(left, scope) === null ? left : right
  );
  if (
    column === null ||
    column === 'unknown' ||
    literal === null ||
    literal === 'null'
  )
    return;
  if (column === 'boolean') {
    checkBoolean(left, right, scope, ctx);
    return;
  }
  checkTextNumber(column, literal, ctx);
  checkNumberString(column, literal, ctx);
}

function checkBoolean(left: Node, right: Node, scope: Scope, ctx: Ctx): void {
  const other = columnTypeOf(left, scope) === null ? left : right;
  const text = literalText(other);
  if (literalKind(other) === 'int' && (text === '0' || text === '1')) return;
  ctx.report.add(
    'sql-type-compare',
    'A boolean column is being compared with a value other than 0 or 1. Fix: compare it with 0 or 1, which both engines store for booleans.'
  );
}

function checkTextNumber(column: string, literal: string, ctx: Ctx): void {
  if (!textLike(column)) return;
  if (literal !== 'int' && literal !== 'number') return;
  ctx.report.add(
    'sql-type-compare',
    `${column} compared with a number does not mean the same thing on SQLite and Postgres. Fix: compare it with a string of the stored representation.`
  );
}

function textLike(column: string): boolean {
  if (column === 'text' || column === 'uuid') return true;
  if (column === 'timestamp' || column === 'date') return true;
  return column === 'json';
}

function checkNumberString(column: string, literal: string, ctx: Ctx): void {
  if (!numericColumn(column) || literal !== 'string') return;
  ctx.report.add(
    'sql-type-compare',
    `${column} compared with a string coerces differently on SQLite and Postgres. Fix: compare it with a number.`
  );
}

function numericColumn(column: string): boolean {
  return column === 'integer' || column === 'real' || column === 'numeric';
}

export function columnTypeOf(node: Node, scope: Scope): string | null {
  const ref = columnRef(node);
  if (ref === null || ref.name === '*') return null;
  const relations = [...scope.local, ...scope.outer];
  if (ref.table !== null) return qualifiedType(relations, ref.table, ref.name);
  return soleType(relations, ref.name);
}

function qualifiedType(
  relations: readonly Rel[],
  table: string,
  name: string
): string | null {
  const relation = relations.find((item) => item.alias === table);
  return relation?.columns?.get(name) ?? null;
}

function soleType(relations: readonly Rel[], name: string): string | null {
  let found: string | null = null;
  for (const relation of relations) {
    const type = relation.columns?.get(name);
    if (type === undefined) continue;
    if (found !== null) return null;
    found = type;
  }
  return found;
}

function literalText(node: Node): string | null {
  if (
    node.type === 'number' ||
    node.type === 'single_quote_string' ||
    node.type === 'bool'
  )
    return String(node.value);
  return null;
}

type LiteralKind = 'int' | 'number' | 'string' | 'null';

function literalKind(node: Node): LiteralKind | null {
  if (node.type === 'number')
    return /^-?\d+$/.test(String(node.value)) ? 'int' : 'number';
  if (
    node.type === 'single_quote_string' ||
    node.type === 'double_quote_string'
  )
    return 'string';
  if (node.type === 'null') return 'null';
  return null;
}

export function integerSide(node: Node, scope: Scope): boolean | null {
  if (node.type === 'number') return /^-?\d+$/.test(String(node.value));
  if (node.type === 'cast') return integerCast(node);
  return integerColumn(node, scope);
}

function integerCast(node: Node): boolean | null {
  const target = castTarget(node);
  if (target === null) return null;
  if (intCast(target)) return true;
  if (realCast(target)) return false;
  return null;
}

function intCast(target: string): boolean {
  return target === 'integer' || target === 'int' || target === 'bigint';
}

function realCast(target: string): boolean {
  return (
    target === 'real' ||
    target === 'float' ||
    target === 'numeric' ||
    target === 'double'
  );
}

function integerColumn(node: Node, scope: Scope): boolean | null {
  const type = columnTypeOf(node, scope);
  if (type === null || type === 'unknown') return null;
  return type === 'integer';
}

function castTarget(node: Node): string | null {
  const target = node.target;
  if (!Array.isArray(target) || !isNode(target[0])) return null;
  const dataType = target[0].dataType;
  return typeof dataType === 'string' ? dataType.toLowerCase() : null;
}

export function checkFunction(node: Node, ctx: Ctx): void {
  if (ctx.engine) return;
  const name = functionName(node);
  if (name === null) {
    ctx.report.add(
      'sql-unknown-function',
      'A function call could not be named. Fix: call a function from the portable list, such as coalesce, json_extract, or count.'
    );
    return;
  }
  if (knownFunction(name)) return;
  ctx.report.add(
    'sql-unknown-function',
    `Function ${name} is not in the portable subset. Fix: use coalesce, json_extract, count, sum, min, max, lower, or another listed function. ifnull and group_concat are engine-specific.`
  );
}

function knownFunction(name: string): boolean {
  return FUNCTIONS.has(name);
}
