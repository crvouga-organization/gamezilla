import { columnRef, functionName, operatorOf, walkNodes } from './sql-ast';
import { columnType, resolveColumn } from './sql-columns';
import { isNode, type Node } from './sql-parse';
import type { Ctx, Scope } from './sql-relations';

const FUNCTIONS = new Set([
  'count',
  'sum',
  'min',
  'max',
  'avg',
  'total',
  'coalesce',
  'nullif',
  'cast',
  'lower',
  'upper',
  'length',
  'octet_length',
  'char_length',
  'substr',
  'substring',
  'trim',
  'ltrim',
  'rtrim',
  'replace',
  'abs',
  'round',
  'typeof',
  'iif',
  'instr',
  'json_extract',
  'exists',
]);

export function isPortableFunction(name: string): boolean {
  return FUNCTIONS.has(name);
}

const EQUALITIES = new Set(['=', '!=', '<>']);
const COMPARISONS = new Set(['=', '!=', '<>', '<', '>', '<=', '>=']);
const INTEGER_CASTS = new Set(['integer', 'int', 'bigint']);
const FRACTION_CASTS = new Set(['real', 'float', 'numeric', 'double']);

function literalKind(node: Node): 'int' | 'number' | 'string' | null {
  if (node['type'] === 'number')
    return /^-?\d+$/.test(String(node['value'])) ? 'int' : 'number';
  if (
    node['type'] === 'single_quote_string' ||
    node['type'] === 'double_quote_string'
  )
    return 'string';
  return null;
}

type Comparison = {
  readonly column: string;
  readonly other: Node;
};

const NUMERIC_COLUMNS = new Set(['integer', 'real', 'numeric']);
const STORED_AS_TEXT = new Set(['text', 'uuid', 'timestamp', 'date', 'json']);

function booleanProblem({ other }: Comparison): string | null {
  const zeroOrOne = ['0', '1'].includes(String(other['value']));
  if (literalKind(other) === 'int' && zeroOrOne) return null;
  return 'A boolean column is being compared with a value other than 0 or 1. Fix: compare it with 0 or 1, which both engines store for booleans.';
}

function typeProblem(comparison: Comparison): string | null {
  const { column, other } = comparison;
  const literal = literalKind(other);
  if (literal === null) return null;
  if (column === 'boolean') return booleanProblem(comparison);
  if (STORED_AS_TEXT.has(column) && literal !== 'string')
    return `${column} compared with a number does not mean the same thing on SQLite and Postgres. Fix: compare it with a string of the stored representation.`;
  if (NUMERIC_COLUMNS.has(column) && literal === 'string')
    return `${column} compared with a string coerces differently on SQLite and Postgres. Fix: compare it with a number.`;
  return null;
}

function checkCompare(left: Node, right: Node, scope: Scope, ctx: Ctx): void {
  const leftType = columnType(columnRef(left), scope);
  const column = leftType ?? columnType(columnRef(right), scope);
  if (column === null || column === 'unknown') return;
  const other = leftType === null ? left : right;
  const problem = typeProblem({ column, other });
  if (problem !== null) ctx.report.add('sql-type-compare', problem);
}

function castTarget(node: Node): string | null {
  const target = node['target'];
  if (!Array.isArray(target)) return null;
  const first: unknown = target[0];
  const dataType = isNode(first) ? first['dataType'] : undefined;
  return typeof dataType === 'string' ? dataType.toLowerCase() : null;
}

function integerSide(node: Node, scope: Scope): boolean | null {
  if (node['type'] === 'number') return /^-?\d+$/.test(String(node['value']));
  if (node['type'] === 'cast') {
    const target = castTarget(node) ?? '';
    if (INTEGER_CASTS.has(target)) return true;
    return FRACTION_CASTS.has(target) ? false : null;
  }
  const type = columnType(columnRef(node), scope);
  if (type === null || type === 'unknown') return null;
  return type === 'integer';
}

function checkDivision(left: Node, right: Node, scope: Scope, ctx: Ctx): void {
  if (ctx.engine) return;
  if (integerSide(left, scope) !== true) return;
  if (integerSide(right, scope) !== true) return;
  ctx.report.add(
    'sql-integer-division',
    'Dividing two integers yields an integer on SQLite and a numeric value on Postgres. Fix: cast at least one side with CAST(x AS REAL).'
  );
}

function checkNull(node: Node, left: Node, right: Node, ctx: Ctx): void {
  const operator = operatorOf(node);
  if (!EQUALITIES.has(operator)) return;
  if (left['type'] !== 'null' && right['type'] !== 'null') return;
  ctx.report.add(
    'sql-null-eq',
    `${operator} NULL is never true in SQL. Fix: use IS NULL or IS NOT NULL.`
  );
}

function checkBinary(node: Node, scope: Scope, ctx: Ctx): void {
  const left = node['left'];
  const right = node['right'];
  if (!isNode(left) || !isNode(right)) return;
  checkNull(node, left, right, ctx);
  const operator = operatorOf(node);
  if (operator === '/') checkDivision(left, right, scope, ctx);
  if (COMPARISONS.has(operator)) checkCompare(left, right, scope, ctx);
}

function checkFunction(node: Node, ctx: Ctx): void {
  if (ctx.engine) return;
  const name = functionName(node);
  if (name === null) {
    ctx.report.add(
      'sql-unknown-function',
      'A function call could not be named. Fix: call a function from the portable list, such as coalesce, json_extract, or count.'
    );
    return;
  }
  if (!FUNCTIONS.has(name)) {
    ctx.report.add(
      'sql-unknown-function',
      `Function ${name} is not in the portable subset. Fix: use coalesce, json_extract, count, sum, min, max, lower, or another listed function. ifnull and group_concat are engine-specific.`
    );
  }
}

function checkNode(node: Node, scope: Scope, ctx: Ctx): void {
  const ref = columnRef(node);
  if (ref !== null) resolveColumn(ref, scope, ctx);
  if (node['type'] === 'binary_expr') checkBinary(node, scope, ctx);
  if (node['type'] === 'function' || node['type'] === 'aggr_func')
    checkFunction(node, ctx);
}

function expressionChildren(node: Node): readonly unknown[] {
  if (node['type'] === 'select') return [];
  if (columnRef(node) !== null) return [node['value']];
  return Object.values(node);
}

export function walkExpressions(
  values: readonly unknown[],
  scope: Scope,
  ctx: Ctx
): Node[] {
  const nested: Node[] = [];
  walkNodes(
    values,
    (node) => {
      if (node['type'] === 'select') nested.push(node);
      else checkNode(node, scope, ctx);
    },
    expressionChildren
  );
  return nested;
}
