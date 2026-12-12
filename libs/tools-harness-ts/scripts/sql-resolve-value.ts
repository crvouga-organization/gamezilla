import ts from 'typescript';
import { pushChildrenReverse, unwrap } from './sql-resolve-session';
import type { Binding, Kind, Resolved } from './sql-resolve-types';
import {
  IDENT_TEXT,
  LIST_FAN_LIMIT,
  SQL_BUILDERS,
  SQL_KINDS,
  STEP_LIMIT,
  STEP_LIMIT_DETAIL,
} from './sql-resolve-types';

export function tagKind(
  expr: ts.Expression,
  env: ReadonlyMap<string, Binding>
): Kind | null {
  const node = unwrap(expr);
  if (!ts.isIdentifier(node)) return null;
  const binding = env.get(node.text);
  if (binding === undefined) return null;
  return kindOf(binding.kind);
}

export function limitBad(): Resolved {
  return {
    kind: 'bad',
    rule: 'sql-unsupported',
    detail: STEP_LIMIT_DETAIL,
  };
}

export function storedBinding(resolved: Resolved): Binding | null {
  if (resolved.kind === 'bad')
    return { kind: 'bad', rule: resolved.rule, detail: resolved.detail };
  if (resolved.kind === 'literal')
    return { kind: 'text', value: resolved.value };
  if (resolved.kind === 'literals')
    return { kind: 'list', values: resolved.values };
  return storedShape(resolved);
}

function storedShape(resolved: Resolved): Binding | null {
  if (resolved.kind === 'value') return { kind: 'value' };
  if (resolved.kind === 'table') return { kind: 'table', name: resolved.name };
  if (resolved.kind === 'tables')
    return { kind: 'tables', names: resolved.names };
  if (resolved.kind === 'sqls' && resolved.sqls.length === 1) {
    const sql = resolved.sqls[0];
    return sql === undefined ? null : { kind: 'fragment', sql };
  }
  return null;
}

export function literalValues(resolved: Resolved): readonly string[] | null {
  if (resolved.kind === 'literal') return [resolved.value];
  if (resolved.kind === 'literals') return resolved.values;
  return null;
}

export function loopValues(
  resolved: Resolved | null
): readonly string[] | null {
  if (resolved === null) return null;
  if (resolved.kind === 'table') return [resolved.name];
  if (resolved.kind === 'tables') return resolved.names;
  return literalValues(resolved);
}

export function isParameter(resolved: Resolved): boolean {
  return (
    resolved.kind === 'value' ||
    resolved.kind === 'literal' ||
    resolved.kind === 'literals'
  );
}

export function kindOf(kind: string): Kind | null {
  if (!SQL_KINDS.has(kind)) return null;
  if (kind === 'sql') return 'sql';
  if (kind === 'ident') return 'ident';
  if (kind === 'idents') return 'idents';
  if (kind === 'raw') return 'raw';
  if (kind === 'unsafe') return 'unsafe';
  if (kind === 'join') return 'join';
  if (kind === 'bulk') return 'bulk';
  if (kind === 'empty') return 'empty';
  return null;
}

export function fan(
  left: readonly string[],
  right: readonly string[]
): string[] {
  const out: string[] = [];
  for (const prefix of left)
    for (const suffix of right) out.push(`${prefix}${suffix}`);
  return out;
}

export function combineParts(
  parts: readonly (readonly string[])[],
  separator: string,
  prefix: string,
  suffix: string
): readonly string[] | null {
  let acc = [prefix];
  for (let index = 0; index < parts.length; index += 1) {
    const alts = parts[index] ?? ['?'];
    const glue = index === 0 ? '' : separator;
    const next: string[] = [];
    if (!fanInto(acc, alts, glue, next)) return null;
    acc = next;
  }
  return acc.map((sql) => `${sql}${suffix}`);
}

function fanInto(
  acc: readonly string[],
  alts: readonly string[],
  glue: string,
  next: string[]
): boolean {
  for (const head of acc) {
    for (const alt of alts) {
      next.push(`${head}${glue}${alt}`);
      if (next.length > LIST_FAN_LIMIT) return false;
    }
  }
  return true;
}

export function asPieces(
  resolved: Resolved | null
): readonly string[] | Resolved {
  if (resolved?.kind === 'bad') return resolved;
  if (resolved?.kind === 'sqls') return resolved.sqls;
  return ['?'];
}

export function piecesFromResolved(
  resolved: Resolved | null
): readonly (readonly string[])[] | Resolved | null {
  if (resolved === null) return null;
  if (resolved.kind === 'bad') return resolved;
  if (resolved.kind === 'sqls') return [resolved.sqls];
  if (isParameter(resolved)) return [['?']];
  return null;
}

export function isParts(
  value: readonly (readonly string[])[] | Resolved | null
): value is readonly (readonly string[])[] {
  return Array.isArray(value);
}

export function definedTable(node: ts.CallExpression): Resolved | null {
  const callee = unwrap(node.expression);
  if (!ts.isIdentifier(callee) || callee.text !== 'defineTable') return null;
  const argument = node.arguments[0];
  if (argument === undefined) return null;
  const object = unwrap(argument);
  if (!ts.isObjectLiteralExpression(object)) return null;
  const name = objectStringProp(object, 'name');
  if (name === null || !IDENT_TEXT.test(name)) return null;
  return { kind: 'table', name };
}

function objectStringProp(
  node: ts.ObjectLiteralExpression,
  name: string
): string | null {
  for (const property of node.properties) {
    if (!assignedName(property, name)) continue;
    if (!ts.isPropertyAssignment(property)) return null;
    const value = unwrap(property.initializer);
    return ts.isStringLiteral(value) ? value.text : null;
  }
  return null;
}

function assignedName(
  property: ts.ObjectLiteralElementLike,
  name: string
): boolean {
  if (!ts.isPropertyAssignment(property)) return false;
  const key = property.name;
  if (ts.isIdentifier(key) || ts.isStringLiteral(key)) return key.text === name;
  return false;
}

export function callbackBuildsSql(
  callback: ts.ArrowFunction | ts.FunctionExpression
): boolean {
  const pending: ts.Node[] = [callback];
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (pending.length === 0) return false;
    const node = pending.pop();
    if (node === undefined) return false;
    if (buildsSql(node)) return true;
    pushChildrenReverse(pending, node);
  }
  return false;
}

function buildsSql(node: ts.Node): boolean {
  if (ts.isTaggedTemplateExpression(node)) return true;
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    SQL_BUILDERS.has(node.expression.text)
  );
}

export function isPrimitiveArrayType(
  typeNode: ts.TypeNode | undefined
): boolean {
  let current = typeNode;
  for (let steps = 0; steps < 32; steps += 1) {
    if (current === undefined) return false;
    const next = unwrapArrayType(current);
    if (next.kind === 'done') return next.value;
    current = next.type;
  }
  return false;
}

function unwrapArrayType(
  node: ts.TypeNode
): { kind: 'next'; type: ts.TypeNode } | { kind: 'done'; value: boolean } {
  if (ts.isParenthesizedTypeNode(node))
    return { kind: 'next', type: node.type };
  if (ts.isArrayTypeNode(node))
    return { kind: 'done', value: isPrimitiveToken(node.elementType) };
  if (isReadonlyType(node)) return { kind: 'next', type: node.type };
  return { kind: 'done', value: isArrayReference(node) };
}

function isReadonlyType(node: ts.TypeNode): node is ts.TypeOperatorNode {
  return (
    ts.isTypeOperatorNode(node) &&
    node.operator === ts.SyntaxKind.ReadonlyKeyword
  );
}

function isArrayReference(node: ts.TypeNode): boolean {
  if (!ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName))
    return false;
  const name = node.typeName.text;
  if (name !== 'Array' && name !== 'ReadonlyArray') return false;
  const argument = node.typeArguments?.[0];
  return argument !== undefined && isPrimitiveToken(argument);
}

function isPrimitiveToken(typeNode: ts.TypeNode): boolean {
  return (
    typeNode.kind === ts.SyntaxKind.StringKeyword ||
    typeNode.kind === ts.SyntaxKind.NumberKeyword ||
    typeNode.kind === ts.SyntaxKind.BooleanKeyword ||
    typeNode.kind === ts.SyntaxKind.BigIntKeyword
  );
}

export function looksLikeSql(text: string): boolean {
  return /^(?:select|insert|update|delete|with|pragma|create|drop|alter|begin|commit|rollback|vacuum|explain)\b/i.test(
    text.trim()
  );
}

export function executableSqlText(
  argument: ts.Expression,
  resolved: Resolved | null
): string | null {
  const structural = sqlTextFromTree(unwrap(argument));
  if (structural !== null) return structural;
  return resolvedSqlText(resolved);
}

function resolvedSqlText(resolved: Resolved | null): string | null {
  if (resolved?.kind === 'literal') return resolved.value;
  if (resolved?.kind !== 'literals') return null;
  return resolved.values.find((value) => looksLikeSql(value)) ?? null;
}

function sqlTextFromTree(start: ts.Expression): string | null {
  const pending: ts.Expression[] = [start];
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (pending.length === 0) return null;
    const node = pending.pop();
    if (node === undefined) return null;
    const text = ownSqlText(node);
    if (text !== null) return text;
    pushPlus(pending, node);
  }
  return null;
}

function ownSqlText(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text;
  return null;
}

function pushPlus(pending: ts.Expression[], node: ts.Expression): void {
  if (!ts.isBinaryExpression(node)) return;
  if (node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return;
  pending.push(unwrap(node.right));
  pending.push(unwrap(node.left));
}

export function opaqueList(kind: 'join' | 'bulk'): Resolved {
  const detail =
    kind === 'bulk'
      ? 'bulk() row shape is not visible. Fix: pass an array literal, or map each row to an array literal of values, so the column count is static.'
      : 'join() list is not a static array of fragments. Fix: pass an array literal of sql tags, or write the statement as one template.';
  return { kind: 'bad', rule: 'sql-opaque-fragment', detail };
}

export function fanOverflow(kind: 'join' | 'bulk'): Resolved {
  const detail =
    kind === 'bulk'
      ? 'bulk() has too many alternatives to check. Fix: split the insert.'
      : 'join() has too many alternatives to check. Fix: split the statement.';
  return { kind: 'bad', rule: 'sql-opaque-fragment', detail };
}

export function glueBad(): Resolved {
  return {
    kind: 'bad',
    rule: 'sql-opaque-fragment',
    detail: 'join() and bulk() separators must be string literals.',
  };
}

export function mapCallback(
  node: ts.CallExpression
): ts.ArrowFunction | ts.FunctionExpression | null {
  if (
    !ts.isPropertyAccessExpression(node.expression) ||
    node.expression.name.text !== 'map'
  )
    return null;
  const callback = node.arguments[0];
  if (callback === undefined) return null;
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))
    return null;
  return callback;
}
