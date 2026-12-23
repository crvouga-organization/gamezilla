import ts from 'typescript';
import { SQL_BUILDERS } from './sql-resolve-kinds';
import { pushChildrenReverse, unwrap } from './sql-resolve-session';
import type { Resolved } from './sql-resolve-types';
import { IDENT_TEXT, STEP_LIMIT } from './sql-resolve-types';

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
