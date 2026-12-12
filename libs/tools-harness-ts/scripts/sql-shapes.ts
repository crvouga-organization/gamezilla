import ts from 'typescript';
import { constantInitializer, declarationOf, unwrap } from './sql-lexical';
import { callbackAt, methodName, returnedExpressions } from './sql-syntax';
import type { TypeOracle } from './sql-types';

export type Row =
  | { readonly kind: 'literal'; readonly node: ts.ArrayLiteralExpression }
  | { readonly kind: 'arity'; readonly count: number };

type Item = {
  readonly expression: ts.Expression;
  readonly role: 'rows' | 'row';
};

const SAME_ROWS = new Set([
  'slice',
  'filter',
  'sort',
  'toSorted',
  'reverse',
  'toReversed',
]);
const CHUNK_RUNNERS = new Set(['runSqlChunks', 'querySqlChunks']);
const SHAPE_LIMIT = 256;

export function chunkRunner(call: ts.CallExpression): boolean {
  return (
    ts.isIdentifier(call.expression) && CHUNK_RUNNERS.has(call.expression.text)
  );
}

function chunkedItems(identifier: ts.Identifier): ts.Expression | null {
  const declaration = declarationOf(identifier);
  if (declaration === null || !ts.isParameter(declaration)) return null;
  const callback = declaration.parent;
  const call = callback.parent;
  if (!ts.isCallExpression(call) || !chunkRunner(call)) return null;
  if (call.arguments[2] !== callback) return null;
  return call.arguments[0] ?? null;
}

function originOf(identifier: ts.Identifier): ts.Expression | null {
  return constantInitializer(identifier) ?? chunkedItems(identifier);
}

function onlyReturn(body: ts.ConciseBody): ts.Expression | null {
  const returned = returnedExpressions(body);
  return returned.length === 1 ? (returned[0] ?? null) : null;
}

function localReturn(callee: ts.Expression): ts.Expression | null {
  if (!ts.isIdentifier(callee)) return null;
  const declaration = declarationOf(callee);
  if (declaration === null) return null;
  if (ts.isFunctionDeclaration(declaration))
    return declaration.body === undefined ? null : onlyReturn(declaration.body);
  const value = constantInitializer(callee);
  if (value === null || !ts.isArrowFunction(value)) return null;
  return onlyReturn(value.body);
}

function mappedRow(
  call: ts.CallExpression,
  position: number
): readonly Item[] | null {
  const callback = callbackAt(call, position);
  const row = callback === null ? null : onlyReturn(callback.body);
  return row === null ? null : [{ expression: row, role: 'row' }];
}

function isArrayFrom(call: ts.CallExpression): boolean {
  const target = call.expression;
  return (
    methodName(call) === 'from' &&
    ts.isPropertyAccessExpression(target) &&
    ts.isIdentifier(target.expression) &&
    target.expression.text === 'Array'
  );
}

function rowsOfCall(call: ts.CallExpression): readonly Item[] | null {
  const method = methodName(call);
  if (method === 'map') return mappedRow(call, 0);
  if (isArrayFrom(call)) return mappedRow(call, 1);
  const target = call.expression;
  if (
    method !== null &&
    SAME_ROWS.has(method) &&
    ts.isPropertyAccessExpression(target)
  )
    return [{ expression: target.expression, role: 'rows' }];
  const returned = localReturn(target);
  return returned === null ? null : [{ expression: returned, role: 'rows' }];
}

function elementItem(element: ts.Expression): Item {
  return ts.isSpreadElement(element)
    ? { expression: element.expression, role: 'rows' }
    : { expression: element, role: 'row' };
}

function expandRows(node: ts.Expression): readonly Item[] | null {
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(elementItem);
  if (ts.isCallExpression(node)) return rowsOfCall(node);
  if (!ts.isIdentifier(node)) return null;
  const origin = originOf(node);
  return origin === null ? null : [{ expression: origin, role: 'rows' }];
}

function typedRow(item: Item, types: TypeOracle): readonly Row[] | null {
  const count =
    item.role === 'rows'
      ? types.rowArity(item.expression)
      : types.tupleArity(item.expression);
  return count === null ? null : [{ kind: 'arity', count }];
}

type Expanded = {
  readonly rows: readonly Row[];
  readonly items: readonly Item[];
};

function expand(item: Item, types: TypeOracle): Expanded | null {
  const node = unwrap(item.expression);
  if (item.role === 'row') {
    if (ts.isArrayLiteralExpression(node))
      return { rows: [{ kind: 'literal', node }], items: [] };
    const origin = ts.isIdentifier(node) ? originOf(node) : null;
    if (origin !== null)
      return { rows: [], items: [{ expression: origin, role: 'row' }] };
  }
  const items = item.role === 'rows' ? expandRows(node) : null;
  if (items !== null) return { rows: [], items };
  const rows = typedRow(item, types);
  return rows === null ? null : { rows, items: [] };
}

export function rowsOf(
  expression: ts.Expression,
  types: TypeOracle
): readonly Row[] | null {
  const pending: Item[] = [{ expression, role: 'rows' }];
  const found: Row[] = [];
  for (let step = 0; step < SHAPE_LIMIT; step++) {
    const item = pending.pop();
    if (item === undefined) return found.length === 0 ? null : found;
    const expanded = expand(item, types);
    if (expanded === null) return null;
    found.push(...expanded.rows);
    pending.push(...[...expanded.items].reverse());
  }
  return null;
}

export function constantArray(
  expression: ts.Expression
): ts.ArrayLiteralExpression | null {
  const node = unwrap(expression);
  if (!ts.isIdentifier(node)) return null;
  const origin = constantInitializer(node);
  if (origin === null) return null;
  const value = unwrap(origin);
  return ts.isArrayLiteralExpression(value) ? value : null;
}
