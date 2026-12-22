import ts from 'typescript';
import { walkAst } from './p10-walk';
import { applyEdits, expressionStrictEdit } from './refactor-shared';

export type StrictTsKind =
  | 'require-await'
  | 'dot-notation'
  | 'restrict-plus-operands'
  | 'consistent-type-definitions'
  | 'no-empty-function';

type StrictTsEdit = {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
  readonly rule: StrictTsKind;
};

export type StrictTsResult = {
  readonly changed: boolean;
  readonly text: string;
  readonly counts: Readonly<Partial<Record<StrictTsKind, number>>>;
};

const TEST_RUNNER_NAMES: ReadonlySet<string> = new Set([
  'test',
  'it',
  'beforeEach',
  'afterEach',
  'beforeAll',
  'afterAll',
]);

function isPromiseLikeType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const stack: ts.Type[] = [type];
  for (let steps = 0; steps < 64 && stack.length > 0; steps += 1) {
    const current = stack.pop();
    if (current === undefined) return false;
    if (current.isUnion()) {
      for (const member of current.types) stack.push(member);
      continue;
    }
    const thenProp = checker.getPropertyOfType(current, 'then');
    if (thenProp === undefined || thenProp.getName() !== 'then') return false;
  }
  return stack.length === 0;
}

function hasExplicitPromiseReturn(
  node: ts.FunctionLikeDeclaration,
  checker: ts.TypeChecker
): boolean {
  if (node.type === undefined) return false;
  return isPromiseLikeType(checker.getTypeFromTypeNode(node.type), checker);
}

function isTestCallbackArg(node: ts.Node): boolean {
  const parent = node.parent;
  if (!ts.isCallExpression(parent)) return false;
  const callee = parent.expression;
  if (ts.isIdentifier(callee) && TEST_RUNNER_NAMES.has(callee.text)) {
    return true;
  }
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    TEST_RUNNER_NAMES.has(callee.expression.text)
  );
}

type BodyScan = {
  hasAwait: boolean;
  hasThrow: boolean;
  hasTry: boolean;
  hasYieldOrArgs: boolean;
  readonly returns: ts.ReturnStatement[];
};

function isAwaitNode(node: ts.Node): boolean {
  return (
    ts.isAwaitExpression(node) ||
    (ts.isForOfStatement(node) && node.awaitModifier !== undefined)
  );
}

function recordBodyNode(node: ts.Node, scan: BodyScan): void {
  if (isAwaitNode(node)) scan.hasAwait = true;
  if (ts.isThrowStatement(node)) scan.hasThrow = true;
  if (ts.isTryStatement(node)) scan.hasTry = true;
  if (
    ts.isYieldExpression(node) ||
    (ts.isIdentifier(node) && node.text === 'arguments')
  ) {
    scan.hasYieldOrArgs = true;
  }
  if (ts.isReturnStatement(node)) scan.returns.push(node);
}

function scanOwnBody(body: ts.ConciseBody): BodyScan {
  const scan: BodyScan = {
    hasAwait: false,
    hasThrow: false,
    hasTry: false,
    hasYieldOrArgs: false,
    returns: [],
  };
  const stack: ts.Node[] = [body];
  for (let steps = 0; steps < 50_000 && stack.length > 0; steps += 1) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node !== body && ts.isFunctionLike(node)) continue;
    recordBodyNode(node, scan);
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return scan;
}

function asyncModifierOf(
  node: ts.FunctionLikeDeclaration
): ts.Modifier | undefined {
  if (!ts.canHaveModifiers(node)) return undefined;
  return ts
    .getModifiers(node)
    ?.find((mod) => mod.kind === ts.SyntaxKind.AsyncKeyword);
}

function removeAsyncEdit(
  sf: ts.SourceFile,
  text: string,
  asyncMod: ts.Modifier
): StrictTsEdit {
  const start = asyncMod.getStart(sf);
  let end = asyncMod.getEnd();
  if (text[end] === ' ') end += 1;
  return { start, end, replacement: '', rule: 'require-await' };
}

function isTypeReference(type: ts.Type): type is ts.TypeReference {
  return 'target' in type && type.target !== undefined;
}

function isVoidPromiseReturn(
  node: ts.FunctionLikeDeclaration,
  checker: ts.TypeChecker
): boolean {
  const sig = checker.getSignatureFromDeclaration(node);
  if (sig === undefined) return false;
  const ret = checker.getReturnTypeOfSignature(sig);
  const arg0 = isTypeReference(ret)
    ? checker.getTypeArguments(ret)[0]
    : undefined;
  return arg0 !== undefined && (arg0.flags & ts.TypeFlags.Void) !== 0;
}

function returnRewriteEdits(
  returns: readonly ts.ReturnStatement[],
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsEdit[] | undefined {
  const edits: StrictTsEdit[] = [];
  for (const ret of returns) {
    if (ret.expression === undefined) {
      edits.push({
        start: ret.getStart(sf),
        end: ret.getEnd(),
        replacement: 'return Promise.resolve();',
        rule: 'require-await',
      });
      continue;
    }
    const exprType = checker.getTypeAtLocation(ret.expression);
    if ((exprType.flags & ts.TypeFlags.Void) !== 0) return undefined;
    if (isPromiseLikeType(exprType, checker)) continue;
    edits.push({
      start: ret.expression.getStart(sf),
      end: ret.expression.getEnd(),
      replacement: `Promise.resolve(${ret.expression.getText(sf)})`,
      rule: 'require-await',
    });
  }
  return edits;
}

function blockAlwaysReturns(block: ts.Block): boolean {
  const last = block.statements.at(-1);
  return last !== undefined && ts.isReturnStatement(last);
}

function collectBlockAwaitEdits(
  node: ts.FunctionLikeDeclaration,
  body: ts.Block,
  scan: BodyScan,
  ctx: {
    readonly sf: ts.SourceFile;
    readonly checker: ts.TypeChecker;
    readonly asyncMod: ts.Modifier;
  }
): StrictTsEdit[] {
  const hasEmptyReturn = scan.returns.some((r) => r.expression === undefined);
  const voidPromise = isVoidPromiseReturn(node, ctx.checker);
  if ((hasEmptyReturn || !blockAlwaysReturns(body)) && !voidPromise) {
    return [];
  }
  const returnEdits = returnRewriteEdits(scan.returns, ctx.sf, ctx.checker);
  if (returnEdits === undefined) return [];
  const edits = [
    removeAsyncEdit(ctx.sf, ctx.sf.text, ctx.asyncMod),
    ...returnEdits,
  ];
  if (voidPromise && !blockAlwaysReturns(body)) {
    const closePos = body.getEnd() - 1;
    edits.push({
      start: closePos,
      end: closePos,
      replacement: '  return Promise.resolve();\n',
      rule: 'require-await',
    });
  }
  return edits;
}

function canUnwrapSync(
  node: ts.FunctionLikeDeclaration,
  scan: BodyScan,
  checker: ts.TypeChecker
): boolean {
  return (
    isTestCallbackArg(node) &&
    !hasExplicitPromiseReturn(node, checker) &&
    !scan.hasAwait
  );
}

function expressionAwaitEdits(
  body: ts.Expression,
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  asyncMod: ts.Modifier
): StrictTsEdit[] {
  const bodyType = checker.getTypeAtLocation(body);
  if ((bodyType.flags & ts.TypeFlags.Void) !== 0) return [];
  const wrapped = isPromiseLikeType(bodyType, checker)
    ? body.getText(sf)
    : `Promise.resolve(${body.getText(sf)})`;
  return [
    removeAsyncEdit(sf, sf.text, asyncMod),
    {
      start: body.getStart(sf),
      end: body.getEnd(),
      replacement: wrapped,
      rule: 'require-await',
    },
  ];
}

function bodyAwaitEdits(
  node: ts.FunctionLikeDeclaration,
  body: ts.ConciseBody,
  scan: BodyScan,
  ctx: {
    readonly sf: ts.SourceFile;
    readonly checker: ts.TypeChecker;
    readonly asyncMod: ts.Modifier;
  }
): StrictTsEdit[] {
  if (canUnwrapSync(node, scan, ctx.checker)) {
    return [removeAsyncEdit(ctx.sf, ctx.sf.text, ctx.asyncMod)];
  }
  if (scan.hasThrow || scan.hasTry) return [];
  return ts.isBlock(body)
    ? collectBlockAwaitEdits(node, body, scan, ctx)
    : expressionAwaitEdits(body, ctx.sf, ctx.checker, ctx.asyncMod);
}

function collectRequireAwaitEdits(
  node: ts.FunctionLikeDeclaration,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsEdit[] {
  const body = node.body;
  if (body === undefined || node.asteriskToken !== undefined) return [];
  const asyncMod = asyncModifierOf(node);
  if (asyncMod === undefined) return [];
  const scan = scanOwnBody(body);
  if (scan.hasAwait || scan.hasYieldOrArgs) return [];
  return bodyAwaitEdits(node, body, scan, { sf, checker, asyncMod });
}

function mergedInterfaceNames(sf: ts.SourceFile): ReadonlySet<string> {
  const counts = new Map<string, number>();
  for (const stmt of sf.statements) {
    if (
      ts.isInterfaceDeclaration(stmt) ||
      ts.isClassDeclaration(stmt) ||
      ts.isModuleDeclaration(stmt)
    ) {
      const name = stmt.name?.text;
      if (name !== undefined) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const merged = new Set<string>();
  for (const [name, count] of counts) {
    if (count > 1) merged.add(name);
  }
  return merged;
}

function interfaceToTypeEdit(
  stmt: ts.InterfaceDeclaration,
  sf: ts.SourceFile,
  merged: ReadonlySet<string>
): StrictTsEdit | undefined {
  if (sf.isDeclarationFile || merged.has(stmt.name.text)) return undefined;
  const mods = ts.canHaveModifiers(stmt) ? (ts.getModifiers(stmt) ?? []) : [];
  if (
    mods.some(
      (m) =>
        m.kind === ts.SyntaxKind.DeclareKeyword ||
        m.kind === ts.SyntaxKind.DefaultKeyword
    )
  ) {
    return undefined;
  }
  const prefix = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ? 'export type '
    : 'type ';
  const typeParams =
    stmt.typeParameters === undefined
      ? ''
      : `<${stmt.typeParameters.map((tp) => tp.getText(sf)).join(', ')}>`;
  const extendsClause = stmt.heritageClauses?.find(
    (c) => c.token === ts.SyntaxKind.ExtendsKeyword
  );
  const bases =
    extendsClause === undefined
      ? ''
      : `${extendsClause.types.map((t) => t.getText(sf)).join(' & ')} & `;
  const bracePos = sf.text.lastIndexOf('{', stmt.members.pos);
  const body = sf.text.slice(Math.max(0, bracePos), stmt.getEnd());
  return {
    start: stmt.getStart(sf),
    end: stmt.getEnd(),
    replacement: `${prefix}${stmt.name.text}${typeParams} = ${bases}${body};`,
    rule: 'consistent-type-definitions',
  };
}

function emptyArrowEdit(
  node: ts.ArrowFunction,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsEdit | undefined {
  if (/\.test\.[cm]?[jt]sx?$/.test(sf.fileName)) return undefined;
  if (!ts.isBlock(node.body) || node.body.statements.length > 0)
    return undefined;
  const k = node.type?.kind;
  if (
    k !== undefined &&
    k !== ts.SyntaxKind.VoidKeyword &&
    k !== ts.SyntaxKind.UndefinedKeyword
  ) {
    return undefined;
  }
  const ret = checker
    .getContextualType(node)
    ?.getCallSignatures()[0]
    ?.getReturnType();
  if (
    ret !== undefined &&
    (ret.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)) === 0
  ) {
    return undefined;
  }
  return {
    start: node.body.getStart(sf),
    end: node.body.getEnd(),
    replacement: 'undefined',
    rule: 'no-empty-function',
  };
}

function dropOverlappingEdits(edits: readonly StrictTsEdit[]): StrictTsEdit[] {
  const ordered = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: StrictTsEdit[] = [];
  let lastEnd = -1;
  for (const edit of ordered) {
    if (edit.start < lastEnd) continue;
    kept.push(edit);
    lastEnd = edit.end;
  }
  return kept.sort((a, b) => b.start - a.start);
}

export function refactorStrictTsSourceFile(
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsResult {
  const edits: StrictTsEdit[] = [];
  const merged = mergedInterfaceNames(sf);
  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt)) {
      const edit = interfaceToTypeEdit(stmt, sf, merged);
      if (edit !== undefined) edits.push(edit);
    }
  }
  walkAst(sf, {
    enter: (node) => {
      if (
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node)
      ) {
        edits.push(...collectRequireAwaitEdits(node, sf, checker));
      }
      const exprEdit = expressionStrictEdit(node, sf, checker);
      if (exprEdit !== undefined) edits.push(exprEdit);
      if (ts.isArrowFunction(node)) {
        const edit = emptyArrowEdit(node, sf, checker);
        if (edit !== undefined) edits.push(edit);
      }
    },
    exit: () => undefined,
  });
  const kept = dropOverlappingEdits(edits);
  if (kept.length === 0) return { changed: false, text: sf.text, counts: {} };
  const counts: Partial<Record<StrictTsKind, number>> = {};
  for (const edit of kept) counts[edit.rule] = (counts[edit.rule] ?? 0) + 1;
  return { changed: true, text: applyEdits(sf.text, kept), counts };
}
