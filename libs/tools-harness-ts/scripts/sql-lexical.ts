import ts from 'typescript';
import { boundedTreeWalk, syntaxChildren, unwindBounded } from './bounded-walk';

export function unwrap(expression: ts.Expression): ts.Expression {
  return unwindBounded(expression, (current) => {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current)
    )
      return current.expression;
    return undefined;
  });
}

export type Declaration =
  | ts.VariableDeclaration
  | ts.ParameterDeclaration
  | ts.FunctionDeclaration;

function statementsOf(node: ts.Node): readonly ts.Statement[] {
  if (ts.isBlock(node) || ts.isSourceFile(node)) return node.statements;
  if (ts.isCaseClause(node) || ts.isDefaultClause(node)) return node.statements;
  return [];
}

function listed(node: ts.Node): readonly Declaration[] {
  if (ts.isFunctionLike(node)) return [...node.parameters];
  if (
    (ts.isForStatement(node) || ts.isForOfStatement(node)) &&
    node.initializer !== undefined &&
    ts.isVariableDeclarationList(node.initializer)
  )
    return [...node.initializer.declarations];
  return statementsOf(node).flatMap((statement): readonly Declaration[] => {
    if (ts.isFunctionDeclaration(statement)) return [statement];
    if (!ts.isVariableStatement(statement)) return [];
    return [...statement.declarationList.declarations];
  });
}

function named(declaration: Declaration, name: string): boolean {
  const own = declaration.name;
  if (own === undefined) return false;
  return ts.isIdentifier(own) && own.text === name;
}

export function declarationOf(identifier: ts.Identifier): Declaration | null {
  let found: Declaration | null = null;
  unwindBounded<ts.Node>(identifier, (node) => {
    if (found !== null || ts.isSourceFile(node)) return undefined;
    const scope = node.parent;
    found = listed(scope).find((item) => named(item, identifier.text)) ?? null;
    return scope;
  });
  return found;
}

export function initializerOf(
  declaration: Declaration | null
): ts.Expression | null {
  if (declaration === null || !ts.isVariableDeclaration(declaration))
    return null;
  const list = declaration.parent;
  if (!ts.isVariableDeclarationList(list)) return null;
  if ((list.flags & ts.NodeFlags.Const) === 0) return null;
  return declaration.initializer ?? null;
}

export function references(declaration: Declaration): readonly ts.Identifier[] {
  const name = declaration.name;
  if (name === undefined || !ts.isIdentifier(name)) return [];
  const found: ts.Identifier[] = [];
  boundedTreeWalk<ts.Node>(
    [declaration.getSourceFile()],
    syntaxChildren,
    (node) => {
      if (!ts.isIdentifier(node) || node === name) return;
      if (node.text !== name.text) return;
      if (declarationOf(node) === declaration) found.push(node);
    }
  );
  return found;
}

const MUTATORS = new Set(['push', 'unshift', 'splice', 'fill', 'copyWithin']);

function isAssignment(node: ts.Node, target: ts.Node): boolean {
  return (
    ts.isBinaryExpression(node) &&
    node.left === target &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

function mutates(use: ts.Identifier): boolean {
  const parent = use.parent;
  if (isAssignment(parent, use)) return true;
  if (ts.isElementAccessExpression(parent))
    return isAssignment(parent.parent, parent);
  if (!ts.isPropertyAccessExpression(parent)) return false;
  if (isAssignment(parent.parent, parent)) return true;
  return (
    MUTATORS.has(parent.name.text) &&
    ts.isCallExpression(parent.parent) &&
    parent.parent.expression === parent
  );
}

export function isMutated(declaration: Declaration): boolean {
  return references(declaration).some(mutates);
}

export function constantInitializer(
  identifier: ts.Identifier
): ts.Expression | null {
  const declaration = declarationOf(identifier);
  const initializer = initializerOf(declaration);
  if (declaration === null || initializer === null) return null;
  return isMutated(declaration) ? null : initializer;
}

export type GuardKey = { readonly key: string; readonly expected: boolean };

export function declarationKey(declaration: Declaration): string {
  return `${declaration.getSourceFile().fileName}:${String(declaration.pos)}`;
}

function stableName(expression: ts.Expression): string | null {
  const node = unwrap(expression);
  if (!ts.isIdentifier(node)) return null;
  const declaration = declarationOf(node);
  if (declaration === null || ts.isFunctionDeclaration(declaration))
    return null;
  const fixed =
    initializerOf(declaration) !== null || ts.isParameter(declaration);
  if (!fixed || references(declaration).some((use) => mutates(use)))
    return null;
  return declarationKey(declaration);
}

function comparison(node: ts.BinaryExpression): GuardKey | null {
  const operator = node.operatorToken.kind;
  const equal = operator === ts.SyntaxKind.EqualsEqualsEqualsToken;
  if (!equal && operator !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
    return null;
  const name = stableName(node.left);
  if (name === null) return null;
  return { key: `${name}=${node.right.getText()}`, expected: equal };
}

export function guardKey(condition: ts.Expression): GuardKey | null {
  const node = unwrap(condition);
  if (ts.isBinaryExpression(node)) return comparison(node);
  const negated =
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.ExclamationToken;
  const key = stableName(negated ? node.operand : node);
  return key === null ? null : { key, expected: !negated };
}

const PRIMITIVE_KEYWORDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.StringKeyword,
  ts.SyntaxKind.NumberKeyword,
  ts.SyntaxKind.BooleanKeyword,
  ts.SyntaxKind.BigIntKeyword,
]);

function listElement(node: ts.TypeNode): ts.TypeNode | undefined {
  if (ts.isArrayTypeNode(node)) return node.elementType;
  if (!ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName))
    return undefined;
  const name = node.typeName.text;
  if (name !== 'Array' && name !== 'ReadonlyArray') return undefined;
  return node.typeArguments?.[0];
}

export function isPrimitiveArrayType(
  typeNode: ts.TypeNode | undefined
): boolean {
  if (typeNode === undefined) return false;
  const list = unwindBounded(typeNode, (node) => {
    if (ts.isParenthesizedTypeNode(node)) return node.type;
    if (!ts.isTypeOperatorNode(node)) return undefined;
    return node.operator === ts.SyntaxKind.ReadonlyKeyword
      ? node.type
      : undefined;
  });
  const element = listElement(list);
  return element !== undefined && PRIMITIVE_KEYWORDS.has(element.kind);
}
