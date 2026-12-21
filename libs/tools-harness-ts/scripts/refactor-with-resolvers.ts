import ts from 'typescript';
import { walkAst } from './p10-walk';
import type { SpanEdit } from './refactor-shared';

const BINDING_PROPS: ReadonlySet<string> = new Set([
  'promise',
  'resolve',
  'reject',
]);

export type VoidResolverEdit = SpanEdit & {
  readonly rule: 'no-invalid-void-type';
};

function isPromiseWithResolversVoid(node: ts.Node): node is ts.CallExpression {
  if (!ts.isCallExpression(node) || node.arguments.length !== 0) return false;
  const arg = node.typeArguments?.[0];
  if (node.typeArguments?.length !== 1 || arg === undefined) return false;
  if (arg.kind !== ts.SyntaxKind.VoidKeyword) return false;
  const expr = node.expression;
  return (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'Promise' &&
    expr.name.text === 'withResolvers'
  );
}

export function collectSymbolRefs(
  scope: ts.Node,
  sym: ts.Symbol,
  declName: ts.Node,
  checker: ts.TypeChecker
): ts.Identifier[] {
  const refs: ts.Identifier[] = [];
  walkAst(scope, {
    enter: (node) => {
      if (!ts.isIdentifier(node) || node === declName) return;
      if (checker.getSymbolAtLocation(node) === sym) refs.push(node);
    },
    exit: () => undefined,
  });
  return refs;
}

function enclosingBlockScope(varDecl: ts.VariableDeclaration): ts.Node | null {
  const list = varDecl.parent;
  if (
    !ts.isVariableDeclarationList(list) ||
    (list.flags & ts.NodeFlags.Const) === 0
  ) {
    return null;
  }
  const stmt = list.parent;
  if (!ts.isVariableStatement(stmt)) return null;
  const mods = ts.getModifiers(stmt) ?? [];
  if (mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return null;
  const container = stmt.parent;
  return ts.isBlock(container) || ts.isSourceFile(container) ? container : null;
}

function checkResolveCall(
  call: ts.Node,
  callee: ts.Node,
  edits: VoidResolverEdit[]
): boolean {
  if (!ts.isCallExpression(call) || call.expression !== callee) return false;
  if (call.arguments.length === 0) {
    const closeParen = call.getEnd() - 1;
    edits.push({
      start: closeParen,
      end: closeParen,
      replacement: 'undefined',
      rule: 'no-invalid-void-type',
    });
    return true;
  }
  const arg0 = call.arguments[0];
  return (
    call.arguments.length === 1 &&
    arg0 !== undefined &&
    ts.isIdentifier(arg0) &&
    arg0.text === 'undefined'
  );
}

function collectBareResolveEdits(
  resolveId: ts.Identifier,
  scope: ts.Node,
  checker: ts.TypeChecker
): VoidResolverEdit[] | null {
  const sym = checker.getSymbolAtLocation(resolveId);
  if (sym === undefined) return null;
  const edits: VoidResolverEdit[] = [];
  for (const ref of collectSymbolRefs(scope, sym, resolveId, checker)) {
    if (!checkResolveCall(ref.parent, ref, edits)) return null;
  }
  return edits;
}

function collectMemberResolveEdits(
  varId: ts.Identifier,
  scope: ts.Node,
  checker: ts.TypeChecker
): VoidResolverEdit[] | null {
  const sym = checker.getSymbolAtLocation(varId);
  if (sym === undefined) return null;
  const edits: VoidResolverEdit[] = [];
  for (const ref of collectSymbolRefs(scope, sym, varId, checker)) {
    const prop = ref.parent;
    if (!ts.isPropertyAccessExpression(prop) || prop.expression !== ref) {
      return null;
    }
    const member = prop.name.text;
    if (!BINDING_PROPS.has(member)) return null;
    if (member === 'resolve' && !checkResolveCall(prop.parent, prop, edits)) {
      return null;
    }
  }
  return edits;
}

function bindingKey(el: ts.BindingElement): string {
  if (el.dotDotDotToken !== undefined || el.initializer !== undefined) {
    return '';
  }
  if (!ts.isIdentifier(el.name)) return '';
  if (el.propertyName === undefined) return el.name.text;
  return ts.isIdentifier(el.propertyName) ? el.propertyName.text : '';
}

function collectDestructuredEdits(
  pattern: ts.ObjectBindingPattern,
  scope: ts.Node,
  checker: ts.TypeChecker
): VoidResolverEdit[] | null {
  let resolveId: ts.Identifier | undefined;
  for (const el of pattern.elements) {
    const key = bindingKey(el);
    if (!BINDING_PROPS.has(key)) return null;
    if (key === 'resolve' && ts.isIdentifier(el.name)) resolveId = el.name;
  }
  if (resolveId === undefined) return [];
  return collectBareResolveEdits(resolveId, scope, checker);
}

export function isWriteTarget(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isBinaryExpression(parent) && parent.left === node) {
    const op = parent.operatorToken.kind;
    return (
      op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment
    );
  }
  return (
    ts.isDeleteExpression(parent) ||
    ts.isPrefixUnaryExpression(parent) ||
    ts.isPostfixUnaryExpression(parent)
  );
}

function isUndefinedComparison(
  node: ts.Node,
  parent: ts.BinaryExpression
): boolean {
  const op = parent.operatorToken.kind;
  if (op === ts.SyntaxKind.QuestionQuestionToken) return true;
  const isStrictEq =
    op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
    op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
  if (!isStrictEq) return false;
  const other = parent.left === node ? parent.right : parent.left;
  return ts.isIdentifier(other) && other.text === 'undefined';
}

export function isNullishGuard(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) {
    return parent.questionDotToken !== undefined;
  }
  if (ts.isPrefixUnaryExpression(parent)) {
    return parent.operator === ts.SyntaxKind.ExclamationToken;
  }
  return ts.isBinaryExpression(parent) && isUndefinedComparison(node, parent);
}

export function dropOverlappingSpanEdits<T extends SpanEdit>(
  edits: readonly T[]
): T[] {
  const ordered = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: T[] = [];
  let lastEnd = -1;
  for (const edit of ordered) {
    if (edit.start < lastEnd) continue;
    kept.push(edit);
    lastEnd = edit.end;
  }
  return kept.sort((a, b) => b.start - a.start);
}

export function withResolversVoidEdits(
  node: ts.Node,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): VoidResolverEdit[] {
  if (!isPromiseWithResolversVoid(node)) return [];
  const varDecl = node.parent;
  if (!ts.isVariableDeclaration(varDecl) || varDecl.initializer !== node) {
    return [];
  }
  const scope = enclosingBlockScope(varDecl);
  const typeArg = node.typeArguments?.[0];
  if (scope === null || typeArg === undefined) return [];
  const callEdits = ts.isIdentifier(varDecl.name)
    ? collectMemberResolveEdits(varDecl.name, scope, checker)
    : ts.isObjectBindingPattern(varDecl.name)
      ? collectDestructuredEdits(varDecl.name, scope, checker)
      : null;
  if (callEdits === null) return [];
  return [
    {
      start: typeArg.getStart(sf),
      end: typeArg.getEnd(),
      replacement: 'undefined',
      rule: 'no-invalid-void-type',
    },
    ...callEdits,
  ];
}
