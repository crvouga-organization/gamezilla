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

export type ExtraHelperEdit = SpanEdit & {
  readonly rule:
    | 'no-unnecessary-type-arguments'
    | 'no-confusing-void-expression'
    | 'prefer-for-of';
};

const PRIMITIVE_DEFAULT_KINDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.UnknownKeyword,
  ts.SyntaxKind.NeverKeyword,
  ts.SyntaxKind.StringKeyword,
  ts.SyntaxKind.NumberKeyword,
  ts.SyntaxKind.BooleanKeyword,
  ts.SyntaxKind.VoidKeyword,
  ts.SyntaxKind.UndefinedKeyword,
  ts.SyntaxKind.NullKeyword,
]);

function unwrapAlias(
  sym: ts.Symbol | undefined,
  checker: ts.TypeChecker
): ts.Symbol | undefined {
  if (sym === undefined) return undefined;
  return (sym.flags & ts.SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(sym)
    : sym;
}

function isGlobalPromiseSymbol(
  expr: ts.Expression,
  checker: ts.TypeChecker
): boolean {
  const sym = unwrapAlias(checker.getSymbolAtLocation(expr), checker);
  const decls = sym?.declarations ?? [];
  return (
    decls.length > 0 && decls.every((d) => d.getSourceFile().isDeclarationFile)
  );
}

function countKeptTypeArgs(
  args: ts.NodeArray<ts.TypeNode>,
  params: readonly ts.TypeParameterDeclaration[]
): number {
  let keepCount = args.length;
  for (let i = args.length - 1; i >= 0; i -= 1) {
    const arg = args[i];
    const def = params[i]?.default;
    if (
      arg === undefined ||
      def === undefined ||
      !PRIMITIVE_DEFAULT_KINDS.has(def.kind) ||
      arg.kind !== def.kind
    ) {
      break;
    }
    keepCount = i;
  }
  return keepCount;
}

function declTypeParams(
  sym: ts.Symbol | undefined
): readonly ts.TypeParameterDeclaration[] | undefined {
  const decl = sym?.declarations?.[0];
  if (decl === undefined) return undefined;
  return ts.isTypeAliasDeclaration(decl) ||
    ts.isInterfaceDeclaration(decl) ||
    ts.isClassDeclaration(decl) ||
    ts.isClassExpression(decl)
    ? decl.typeParameters
    : undefined;
}

function classTypeParams(
  node: ts.NewExpression,
  checker: ts.TypeChecker
): readonly ts.TypeParameterDeclaration[] | undefined {
  const decl = unwrapAlias(
    checker.getSymbolAtLocation(node.expression),
    checker
  )?.declarations?.[0];
  const isClass =
    decl !== undefined &&
    (ts.isClassDeclaration(decl) || ts.isClassExpression(decl));
  return isClass && decl.typeParameters?.length
    ? decl.typeParameters
    : undefined;
}

function typeParamsForExprCall(
  node: ts.CallExpression | ts.NewExpression,
  checker: ts.TypeChecker
): {
  readonly params: readonly ts.TypeParameterDeclaration[];
  readonly sigDecl: ts.SignatureDeclaration | undefined;
} | null {
  const sigDecl = checker.getResolvedSignature(node)?.getDeclaration();
  const sigParams =
    sigDecl !== undefined && 'typeParameters' in sigDecl
      ? sigDecl.typeParameters
      : undefined;
  if (sigParams !== undefined && sigParams.length > 0) {
    return { params: sigParams, sigDecl };
  }
  const canFallback =
    ts.isNewExpression(node) &&
    (sigDecl === undefined || ts.isConstructorDeclaration(sigDecl));
  const params = canFallback ? classTypeParams(node, checker) : undefined;
  return params === undefined ? null : { params, sigDecl };
}

function droppedParamsReferenced(
  dropped: ReadonlySet<string>,
  sigDecl: ts.SignatureDeclaration | undefined
): boolean {
  if (sigDecl === undefined) return true;
  let found = false;
  for (const param of sigDecl.parameters) {
    if (param.type === undefined) continue;
    walkAst(param.type, {
      enter: (n) => {
        if (ts.isIdentifier(n) && dropped.has(n.text)) found = true;
      },
      exit: () => undefined,
    });
    if (found) return true;
  }
  return false;
}

function stripTrailingTypeArgsEdit(
  baseEnd: number,
  nodeEnd: number,
  args: ts.NodeArray<ts.TypeNode>,
  keepCount: number
): ExtraHelperEdit {
  const start =
    keepCount === 0 ? baseEnd : (args[keepCount - 1]?.getEnd() ?? nodeEnd);
  return {
    start,
    end: nodeEnd,
    replacement: keepCount === 0 ? '' : '>',
    rule: 'no-unnecessary-type-arguments',
  };
}

function closingAngleEnd(
  args: ts.NodeArray<ts.TypeNode>,
  sf: ts.SourceFile
): number | undefined {
  const last = args.at(-1);
  if (last === undefined) return undefined;
  const close = sf.text.indexOf('>', last.getEnd());
  return close === -1 ? undefined : close + 1;
}

function typeRefTypeArgsEdit(
  node: ts.TypeReferenceNode,
  args: ts.NodeArray<ts.TypeNode>,
  checker: ts.TypeChecker
): ExtraHelperEdit | undefined {
  const params = declTypeParams(
    unwrapAlias(checker.getSymbolAtLocation(node.typeName), checker)
  );
  const keepCount =
    params === undefined ? args.length : countKeptTypeArgs(args, params);
  if (keepCount === args.length) return undefined;
  return stripTrailingTypeArgsEdit(
    node.typeName.getEnd(),
    node.getEnd(),
    args,
    keepCount
  );
}

function exprTypeArgsEdit(
  node: ts.CallExpression | ts.NewExpression,
  args: ts.NodeArray<ts.TypeNode>,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): ExtraHelperEdit | undefined {
  const info = typeParamsForExprCall(node, checker);
  if (info === null) return undefined;
  const keepCount = countKeptTypeArgs(args, info.params);
  if (keepCount === args.length) return undefined;
  if ((node.arguments?.length ?? 0) > 0) {
    const dropped = new Set(
      info.params.slice(keepCount).map((p) => p.name.text)
    );
    if (droppedParamsReferenced(dropped, info.sigDecl)) return undefined;
  }
  const closeEnd = closingAngleEnd(args, sf);
  return closeEnd === undefined
    ? undefined
    : stripTrailingTypeArgsEdit(
        node.expression.getEnd(),
        closeEnd,
        args,
        keepCount
      );
}

export function unnecessaryTypeArgsAnyEdit(
  node: ts.TypeReferenceNode | ts.CallExpression | ts.NewExpression,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): ExtraHelperEdit | undefined {
  const args = node.typeArguments;
  if (args === undefined || args.length === 0) return undefined;
  return ts.isTypeReferenceNode(node)
    ? typeRefTypeArgsEdit(node, args, checker)
    : exprTypeArgsEdit(node, args, sf, checker);
}

const TEST_RUNNER_NAMES: ReadonlySet<string> = new Set([
  'test',
  'it',
  'beforeEach',
  'afterEach',
  'beforeAll',
  'afterAll',
]);

export function isTestCallbackArg(node: ts.Node): boolean {
  const p = node.parent;
  if (!ts.isCallExpression(p)) return false;
  const c = p.expression;
  if (ts.isIdentifier(c)) return TEST_RUNNER_NAMES.has(c.text);
  return (
    ts.isPropertyAccessExpression(c) &&
    ts.isIdentifier(c.expression) &&
    TEST_RUNNER_NAMES.has(c.expression.text)
  );
}

export function collectOwnNodes(
  root: ts.Node,
  onNode: (node: ts.Node) => boolean
): boolean {
  const stack: ts.Node[] = [root];
  for (let steps = 0; steps < 50_000 && stack.length > 0; steps += 1) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node !== root && ts.isFunctionLike(node)) continue;
    if (onNode(node)) return true;
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return false;
}

function singleCallArg(body: ts.CallExpression): ts.Expression | undefined {
  const arg0 = body.arguments[0];
  return body.arguments.length === 1 &&
    arg0 !== undefined &&
    !ts.isSpreadElement(arg0)
    ? arg0
    : undefined;
}

function globalPromiseMethod(
  body: ts.CallExpression,
  checker: ts.TypeChecker
): string | undefined {
  if (!ts.isPropertyAccessExpression(body.expression)) return undefined;
  const target = body.expression.expression;
  const ok =
    ts.isIdentifier(target) &&
    target.text === 'Promise' &&
    isGlobalPromiseSymbol(target, checker);
  return ok ? body.expression.name.text : undefined;
}

export function isPurePromiseSettledCall(
  body: ts.Expression,
  checker: ts.TypeChecker,
  isPureExpr: (expr: ts.Expression) => boolean,
  isPureError: (expr: ts.Expression, checker: ts.TypeChecker) => boolean
): boolean {
  if (!ts.isCallExpression(body)) return false;
  const method = globalPromiseMethod(body, checker);
  const arg0 = singleCallArg(body);
  if (method === 'resolve') {
    return (
      body.arguments.length === 0 || (arg0 !== undefined && isPureExpr(arg0))
    );
  }
  return (
    method === 'reject' && arg0 !== undefined && isPureError(arg0, checker)
  );
}

function isPromiseWithResolversVoid(node: ts.Node): node is ts.CallExpression {
  if (!ts.isCallExpression(node) || node.arguments.length !== 0) return false;
  const arg =
    node.typeArguments?.length === 1 ? node.typeArguments[0] : undefined;
  const e = node.expression;
  return (
    arg?.kind === ts.SyntaxKind.VoidKeyword &&
    ts.isPropertyAccessExpression(e) &&
    ts.isIdentifier(e.expression) &&
    e.expression.text === 'Promise' &&
    e.name.text === 'withResolvers'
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
