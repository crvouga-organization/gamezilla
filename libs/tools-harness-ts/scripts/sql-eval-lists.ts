import ts from 'typescript';
import { appended, concatenate, fragment } from './sql-alternatives';
import {
  bodyValue,
  bound,
  type Request,
  type Scope,
  type Steps,
  valueOf,
} from './sql-eval-base';
import { mapperOf, representative } from './sql-eval-map';
import { unwrap } from './sql-lexical';
import { constantArray, type Row, rowsOf } from './sql-shapes';
import {
  type Alternative,
  bad,
  isScalar,
  literalsOf,
  opaque,
  type Value,
} from './sql-value';

type Part = readonly Alternative[];
type Parts = readonly Part[] | Value | null;
type Gathering = Generator<Request, Parts, Value | null>;

const PLACEHOLDER: Part = [fragment('?')];

function opaqueList(kind: 'join' | 'bulk'): Value {
  return opaque(
    kind === 'bulk'
      ? 'bulk() row shape is not visible. Fix: pass an array literal, or map each row to an array literal of values, so the column count is static.'
      : 'join() list is not a static array of fragments. Fix: pass an array literal of sql tags, or write the statement as one template.'
  );
}

function pieceOf(value: Value | null): Part | Value {
  if (value?.kind === 'bad') return value;
  return value?.kind === 'sqls' ? value.sqls : PLACEHOLDER;
}

function isParts(value: Parts): value is readonly Part[] {
  return Array.isArray(value);
}

function isPart(value: Part | Value): value is Part {
  return Array.isArray(value);
}

function unprovenSpread(
  element: ts.Expression,
  value: Value | null,
  scope: Scope
): boolean {
  if (!ts.isSpreadElement(element) || value !== null) return false;
  return !scope.host.types.isScalarList(element.expression);
}

function* arrayParts(node: ts.ArrayLiteralExpression, scope: Scope): Gathering {
  const parts: Part[] = [];
  for (const element of node.elements) {
    const expression = ts.isSpreadElement(element)
      ? element.expression
      : element;
    const value = yield* valueOf(expression, scope);
    if (unprovenSpread(element, value, scope)) return null;
    const piece = pieceOf(value);
    if (!isPart(piece)) return piece;
    parts.push(piece);
  }
  return parts;
}

function fromValue(value: Value | null): Parts {
  if (value === null || value.kind === 'bad') return value;
  if (value.kind === 'sqls') return [value.sqls];
  return isScalar(value) ? [PLACEHOLDER] : null;
}

function* mappedParts(call: ts.CallExpression, scope: Scope): Gathering {
  const mapper = mapperOf(call);
  if (mapper === null) return null;
  const samples = literalsOf(yield* valueOf(mapper.target, scope));
  if (samples === null) return fromValue(yield* representative(mapper, scope));
  const parts: Part[] = [];
  for (const sample of samples) {
    const inner = bound(scope, mapper.parameter, {
      kind: 'literal',
      value: sample,
    });
    const piece = pieceOf(yield* bodyValue(mapper.callback.body, inner));
    if (!isPart(piece)) return piece;
    parts.push(piece);
  }
  return parts;
}

function* joinParts(list: ts.Expression, scope: Scope): Gathering {
  const node = unwrap(list);
  const literal = ts.isArrayLiteralExpression(node) ? node : null;
  if (literal !== null) return yield* arrayParts(literal, scope);
  if (ts.isCallExpression(node)) {
    const mapped = yield* mappedParts(node, scope);
    if (mapped !== null) return mapped;
  }
  const known = fromValue(yield* valueOf(node, scope));
  if (known !== null) return known;
  if (scope.host.types.isScalarList(node)) return [PLACEHOLDER];
  const constant = constantArray(node);
  return constant === null ? null : yield* arrayParts(constant, scope);
}

function combined(
  parts: readonly Part[],
  glue: readonly [string, string, string]
): Part | null {
  const [separator, prefix, suffix] = glue;
  let built: Part = [fragment(prefix)];
  for (const [index, part] of parts.entries()) {
    const joined = index === 0 ? built : appended(built, separator);
    const next = concatenate(joined, part);
    if (next === null) return null;
    built = next;
  }
  return appended(built, suffix);
}

function* rowElement(element: ts.Expression, scope: Scope): Gathering {
  if (ts.isSpreadElement(element)) {
    const count = scope.host.types.tupleArity(element.expression);
    return count === null ? null : Array<Part>(count).fill(PLACEHOLDER);
  }
  const piece = pieceOf(yield* valueOf(element, scope));
  return isPart(piece) ? [piece] : piece;
}

function* rowParts(row: Row, scope: Scope): Gathering {
  if (row.kind === 'arity') return Array<Part>(row.count).fill(PLACEHOLDER);
  const parts: Part[] = [];
  for (const element of row.node.elements) {
    const found = yield* rowElement(element, scope);
    if (!isParts(found)) return found;
    parts.push(...found);
  }
  return parts;
}

function* bulkParts(
  list: ts.Expression,
  separator: string,
  scope: Scope
): Gathering {
  const rows = rowsOf(list, scope.host.types);
  if (rows === null) return null;
  const parts: Part[] = [];
  for (const row of rows) {
    const found = yield* rowParts(row, scope);
    if (!isParts(found)) return found;
    const formatted = combined(found, [separator, '(', ')']);
    if (formatted === null) return null;
    parts.push(formatted);
  }
  return parts;
}

function* glueOf(
  node: ts.CallExpression,
  scope: Scope
): Generator<Request, [string, string, string] | Value, Value | null> {
  const glue: [string, string, string] = [',', '', ''];
  for (const index of [0, 1, 2] as const) {
    const expression = node.arguments[index + 1];
    if (expression === undefined) continue;
    const value = yield* valueOf(expression, scope);
    if (value?.kind !== 'literal')
      return opaque('join() and bulk() separators must be string literals.');
    glue[index] = value.value;
  }
  return glue;
}

export function* listSteps(
  node: ts.CallExpression,
  kind: 'join' | 'bulk',
  scope: Scope
): Steps {
  const [list] = node.arguments;
  if (list === undefined) return opaqueList(kind);
  const glue = yield* glueOf(node, scope);
  if (!Array.isArray(glue)) return glue;
  const parts =
    kind === 'bulk'
      ? yield* bulkParts(list, glue[0], scope)
      : yield* joinParts(list, scope);
  if (parts === null || (isParts(parts) && parts.length === 0))
    return opaqueList(kind);
  if (!isParts(parts)) return parts;
  const sqls = combined(parts, glue);
  if (sqls === null)
    return bad(
      'sql-opaque-fragment',
      `${kind}() has too many alternatives to check. Fix: split the statement.`
    );
  return { kind: 'sqls', sqls };
}
