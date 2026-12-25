import ts from 'typescript';
import { repositoryWorkspace } from './workspace-model';

const ASSERT_METHODS: ReadonlySet<string> = new Set([
  'ok',
  'fail',
  'never',
  'defined',
  'equals',
  'notEquals',
  'enum',
  'oneOf',
  'contains',
  'hasKey',
  'array',
  'nonEmptyArray',
  'field',
  'instanceOf',
  'record',
  'boolean',
  'string',
  'nonEmptyString',
  'number',
  'integer',
  'nonNegative',
  'nonNegativeInteger',
  'positive',
  'positiveInteger',
  'inRange',
  'boundedLength',
  'predicate',
  'notThrows',
  'all',
  'fn',
]);

export const NARROWING_ASSERT_METHODS: ReadonlySet<string> = new Set([
  'ok',
  'defined',
  'equals',
  'notEquals',
  'enum',
  'oneOf',
  'contains',
  'hasKey',
  'array',
  'nonEmptyArray',
  'field',
  'instanceOf',
  'record',
  'boolean',
  'string',
  'nonEmptyString',
  'number',
  'integer',
  'nonNegative',
  'nonNegativeInteger',
  'positive',
  'positiveInteger',
  'predicate',
  'all',
]);

const ASSERT_RECEIVERS = /^(?:assert|crash|check|validation|a|v|active)$/;

export function lineOf(file: ts.SourceFile, position: number): number {
  return file.getLineAndCharacterOfPosition(position).line + 1;
}

export function isTestOrFixturePath(path: string): boolean {
  return (
    path.includes('/tests/') ||
    /\.test\.[cm]?[jt]sx?$/.test(path) ||
    /\.stories\.[cm]?[jt]sx?$/.test(path) ||
    /\.example\.[cm]?[jt]sx?$/.test(path) ||
    path.includes('/fixtures/')
  );
}

export function isProdSrcPath(path: string): boolean {
  return (
    repositoryWorkspace().matchesSource(path) &&
    !isTestOrFixturePath(path) &&
    !path.endsWith('.d.ts')
  );
}

export function fileImportsPresent(file: ts.SourceFile): boolean {
  for (const stmt of file.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      stmt.moduleSpecifier.text === '@pkgs/assert-root-shared-ts/present'
    ) {
      return true;
    }
  }
  return false;
}

export function isHotAssertReceiver(expr: ts.Expression): boolean {
  return (
    ts.isCallExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'hotAssert'
  );
}

export function isCanonicalAssertCall(
  node: ts.CallExpression,
  allowPresent = true
): boolean {
  const callee = node.expression;
  if (ts.isIdentifier(callee)) {
    return (
      callee.text === 'crash' ||
      (allowPresent && callee.text === 'present') ||
      /^assert[A-Z]/.test(callee.text)
    );
  }
  if (!ts.isPropertyAccessExpression(callee)) return false;
  if (!ASSERT_METHODS.has(callee.name.text)) return false;
  if (isHotAssertReceiver(callee.expression)) return true;
  if (callee.expression.kind === ts.SyntaxKind.ThisKeyword) return true;
  return (
    ts.isIdentifier(callee.expression) &&
    ASSERT_RECEIVERS.test(callee.expression.text)
  );
}

export function isDirectAssertMethodCall(
  node: ts.CallExpression
): { readonly method: string; readonly isHot: boolean } | undefined {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const method = callee.name.text;
  if (!ASSERT_METHODS.has(method)) return undefined;
  if (isHotAssertReceiver(callee.expression)) {
    return { method, isHot: true };
  }
  if (
    ts.isIdentifier(callee.expression) &&
    ASSERT_RECEIVERS.test(callee.expression.text)
  ) {
    return { method, isHot: false };
  }
  return undefined;
}
