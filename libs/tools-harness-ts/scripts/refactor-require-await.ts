import ts from 'typescript';

export type RequireAwaitEdit = {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
  readonly rule: 'require-await';
};

export type RequireAwaitPredicates = {
  readonly isPureExpr: (expr: ts.Expression) => boolean;
  readonly isPureError: (
    expr: ts.Expression,
    checker: ts.TypeChecker
  ) => boolean;
  readonly containsUnsafeType: (
    type: ts.Type,
    checker: ts.TypeChecker
  ) => boolean;
  readonly isPromiseLike: (type: ts.Type, checker: ts.TypeChecker) => boolean;
};

export type RequireAwaitContext = {
  readonly sf: ts.SourceFile;
  readonly checker: ts.TypeChecker;
  readonly pure: RequireAwaitPredicates;
};

type RewriteCtx = RequireAwaitContext & { readonly asyncMod: ts.Modifier };

type BodyScan = {
  hasAwait: boolean;
  hasYieldOrArgs: boolean;
  hasSuper: boolean;
  hasFinallyWithReturn: boolean;
  readonly returns: ts.ReturnStatement[];
  readonly identifiers: Set<string>;
};

const TEST_RUNNER_NAMES: ReadonlySet<string> = new Set([
  'test',
  'it',
  'beforeEach',
  'afterEach',
  'beforeAll',
  'afterAll',
]);

function isTypeReference(type: ts.Type): type is ts.TypeReference {
  return 'target' in type && type.target !== undefined;
}

type PromiseTarget = {
  readonly typeArg: string;
  readonly isVoid: boolean;
};

function explicitPromiseTypeArgText(
  node: ts.FunctionLikeDeclaration,
  sf: ts.SourceFile
): string | undefined {
  const t = node.type;
  if (
    t === undefined ||
    !ts.isTypeReferenceNode(t) ||
    !ts.isIdentifier(t.typeName)
  )
    return undefined;
  return t.typeName.text === 'Promise' && t.typeArguments?.length === 1
    ? t.typeArguments[0]?.getText(sf)
    : undefined;
}

function contextualTypeOfFn(
  node: ts.FunctionLikeDeclaration,
  checker: ts.TypeChecker
): ts.Type | undefined {
  if (ts.isExpression(node)) return checker.getContextualType(node);
  if (
    !ts.isMethodDeclaration(node) ||
    !ts.isObjectLiteralExpression(node.parent)
  )
    return undefined;
  const objType = checker.getContextualType(node.parent);
  const propName =
    ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)
      ? node.name.text
      : undefined;
  const prop =
    objType !== undefined && propName !== undefined
      ? checker.getPropertyOfType(objType, propName)
      : undefined;
  return prop === undefined
    ? undefined
    : checker.getTypeOfSymbolAtLocation(prop, node);
}

function enclosingCallOf(
  node: ts.FunctionLikeDeclaration
): ts.CallExpression | undefined {
  if (ts.isCallExpression(node.parent)) return node.parent;
  const obj = ts.isPropertyAssignment(node.parent)
    ? node.parent.parent
    : ts.isMethodDeclaration(node)
      ? node.parent
      : undefined;
  return obj !== undefined &&
    ts.isObjectLiteralExpression(obj) &&
    ts.isCallExpression(obj.parent)
    ? obj.parent
    : undefined;
}

function isGenericCallArg(
  node: ts.FunctionLikeDeclaration,
  checker: ts.TypeChecker
): boolean {
  const call = enclosingCallOf(node);
  if (call === undefined || call.typeArguments !== undefined) return false;
  const d = checker.getResolvedSignature(call)?.getDeclaration();
  return (
    d !== undefined &&
    'typeParameters' in d &&
    (d.typeParameters?.length ?? 0) > 0
  );
}

function singleNonGenericSig(ctxType: ts.Type): ts.Signature | undefined {
  if (ctxType.isUnion()) return undefined;
  const sigs = ctxType.getCallSignatures();
  const sig = sigs.length === 1 ? sigs[0] : undefined;
  return sig !== undefined && (sig.getTypeParameters()?.length ?? 0) === 0
    ? sig
    : undefined;
}

function contextualPromiseTarget(
  node: ts.FunctionLikeDeclaration,
  ctx: RequireAwaitContext
): PromiseTarget | undefined {
  if (isGenericCallArg(node, ctx.checker)) return undefined;
  const ctxType = contextualTypeOfFn(node, ctx.checker);
  const sig = ctxType === undefined ? undefined : singleNonGenericSig(ctxType);
  const ret = sig?.getReturnType();
  if (
    ret === undefined ||
    !ctx.pure.isPromiseLike(ret, ctx.checker) ||
    !isTypeReference(ret)
  )
    return undefined;
  const arg0 = ctx.checker.getTypeArguments(ret)[0];
  if (arg0 === undefined || ctx.pure.containsUnsafeType(arg0, ctx.checker))
    return undefined;
  return (arg0.flags & ts.TypeFlags.Void) !== 0
    ? { typeArg: 'void', isVoid: true }
    : { typeArg: '', isVoid: false };
}

function resolvePromiseTarget(
  node: ts.FunctionLikeDeclaration,
  ctx: RequireAwaitContext
): PromiseTarget | undefined {
  if (node.type !== undefined) {
    const typeArg = explicitPromiseTypeArgText(node, ctx.sf);
    if (typeArg === undefined) return undefined;
    const declared = ctx.checker.getTypeFromTypeNode(node.type);
    if (!ctx.pure.isPromiseLike(declared, ctx.checker)) return undefined;
    const arg0 = isTypeReference(declared)
      ? ctx.checker.getTypeArguments(declared)[0]
      : undefined;
    return {
      typeArg,
      isVoid: arg0 !== undefined && (arg0.flags & ts.TypeFlags.Void) !== 0,
    };
  }
  return contextualPromiseTarget(node, ctx);
}

function isVoidPromiseReturn(
  node: ts.FunctionLikeDeclaration,
  ctx: RequireAwaitContext
): boolean {
  return resolvePromiseTarget(node, ctx)?.isVoid === true;
}

function isTestCallbackArg(node: ts.Node): boolean {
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

function collectOwnNodes(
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

function isFinallyWithReturn(node: ts.Node): boolean {
  if (!ts.isTryStatement(node) || node.finallyBlock === undefined) return false;
  const hasRet = (root: ts.Node): boolean =>
    collectOwnNodes(root, (n) => ts.isReturnStatement(n));
  return (
    hasRet(node.tryBlock) ||
    (node.catchClause !== undefined && hasRet(node.catchClause))
  );
}

function recordStmtOrIdent(node: ts.Node, scan: BodyScan): void {
  if (ts.isIdentifier(node)) {
    scan.identifiers.add(node.text);
    if (node.text === 'arguments') scan.hasYieldOrArgs = true;
    return;
  }
  if (ts.isReturnStatement(node)) scan.returns.push(node);
}

function recordBodyNode(node: ts.Node, scan: BodyScan): void {
  if (
    ts.isAwaitExpression(node) ||
    (ts.isForOfStatement(node) && node.awaitModifier !== undefined)
  )
    scan.hasAwait = true;
  if (ts.isYieldExpression(node)) scan.hasYieldOrArgs = true;
  if (node.kind === ts.SyntaxKind.SuperKeyword) scan.hasSuper = true;
  if (isFinallyWithReturn(node)) scan.hasFinallyWithReturn = true;
  recordStmtOrIdent(node, scan);
}

function scanOwnBody(body: ts.ConciseBody): BodyScan {
  const scan: BodyScan = {
    hasAwait: false,
    hasYieldOrArgs: false,
    hasSuper: false,
    hasFinallyWithReturn: false,
    returns: [],
    identifiers: new Set<string>(),
  };
  collectOwnNodes(body, (node) => {
    recordBodyNode(node, scan);
    return false;
  });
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
  asyncMod: ts.Modifier
): RequireAwaitEdit {
  const start = asyncMod.getStart(sf);
  let end = asyncMod.getEnd();
  if (sf.text[end] === ' ') end += 1;
  return { start, end, replacement: '', rule: 'require-await' };
}

function pickResolveName(scan: BodyScan, body: ts.Block): string | undefined {
  const last = body.statements.at(-1);
  if (
    scan.returns.length === 0 &&
    last !== undefined &&
    ts.isThrowStatement(last)
  )
    return '';
  return ['resolve', 'resolvePromise', 'resolveResult'].find(
    (n) => !scan.identifiers.has(n)
  );
}

function blockEndsWithBranch(block: ts.Block): boolean {
  const l = block.statements.at(-1);
  return (
    l !== undefined &&
    (ts.isSwitchStatement(l) || ts.isIfStatement(l) || ts.isThrowStatement(l))
  );
}

function blockAlwaysExits(block: ts.Block): boolean {
  const l = block.statements.at(-1);
  return l !== undefined && (ts.isReturnStatement(l) || ts.isThrowStatement(l));
}

function formatReturnReplacement(
  ret: ts.ReturnStatement,
  body: ts.Block,
  resolveName: string,
  meta: {
    readonly voidPromise: boolean;
    readonly ctx: RequireAwaitContext;
  }
): string {
  const isFinal = ret.parent === body && body.statements.at(-1) === ret;
  let core: string;
  if (ret.expression === undefined) {
    core = meta.voidPromise
      ? `${resolveName}();`
      : `${resolveName}(undefined);`;
  } else {
    const exprType = meta.ctx.checker.getTypeAtLocation(ret.expression);
    const exprText = ret.expression.getText(meta.ctx.sf);
    core =
      (exprType.flags & ts.TypeFlags.Void) !== 0
        ? `${exprText}; ${resolveName}();`
        : `${resolveName}(${exprText});`;
  }
  if (isFinal) return core;
  return ts.isBlock(ret.parent) ? `${core} return;` : `{ ${core} return; }`;
}

function applyReturnRewrites(
  body: ts.Block,
  returns: readonly ts.ReturnStatement[],
  resolveName: string,
  meta: {
    readonly voidPromise: boolean;
    readonly ctx: RequireAwaitContext;
  }
): string {
  const sf = meta.ctx.sf;
  const open = body.getStart(sf);
  const close = body.getEnd() - 1;
  const ordered = [...returns].sort((a, b) => a.getStart(sf) - b.getStart(sf));
  let cursor = open + 1;
  let inner = '';
  for (const ret of ordered) {
    inner += sf.text.slice(cursor, ret.getStart(sf));
    inner += formatReturnReplacement(ret, body, resolveName, meta);
    cursor = ret.getEnd();
  }
  inner += sf.text.slice(cursor, close);
  if (!blockAlwaysExits(body)) inner += `\n  ${resolveName}();\n`;
  return inner;
}

function isEmptyVoidAsync(
  node: ts.FunctionLikeDeclaration,
  ctx: RewriteCtx
): boolean {
  if (isVoidPromiseReturn(node, ctx)) return true;
  if (node.type !== undefined) return false;
  return (
    !ts.isExpression(node) || ctx.checker.getContextualType(node) === undefined
  );
}

function singleReplacementEdits(
  target: ts.Node,
  replacement: string,
  ctx: RewriteCtx
): RequireAwaitEdit[] {
  return [
    removeAsyncEdit(ctx.sf, ctx.asyncMod),
    {
      start: target.getStart(ctx.sf),
      end: target.getEnd(),
      replacement,
      rule: 'require-await',
    },
  ];
}

function wrapArrowOrBlock(
  node: ts.FunctionLikeDeclaration,
  arrowText: string,
  blockText: string
): string {
  return ts.isArrowFunction(node) ? arrowText : blockText;
}

function rewritePureSingleStmt(
  node: ts.FunctionLikeDeclaration,
  body: ts.Block,
  stmt: ts.Statement,
  ctx: RewriteCtx
): RequireAwaitEdit[] | undefined {
  if (
    ts.isThrowStatement(stmt) &&
    ctx.pure.isPureError(stmt.expression, ctx.checker)
  ) {
    const exprText = stmt.expression.getText(ctx.sf);
    const out = wrapArrowOrBlock(
      node,
      `Promise.reject(${exprText})`,
      `{ return Promise.reject(${exprText}); }`
    );
    return singleReplacementEdits(body, out, ctx);
  }
  if (
    !ts.isReturnStatement(stmt) ||
    stmt.expression === undefined ||
    !ctx.pure.isPureExpr(stmt.expression)
  )
    return undefined;
  const exprType = ctx.checker.getTypeAtLocation(stmt.expression);
  const exprText = stmt.expression.getText(ctx.sf);
  const val = ctx.pure.isPromiseLike(exprType, ctx.checker)
    ? exprText
    : `Promise.resolve(${exprText})`;
  return singleReplacementEdits(stmt, `return ${val};`, ctx);
}

function rewritePureBlock(
  node: ts.FunctionLikeDeclaration,
  body: ts.Block,
  ctx: RewriteCtx
): RequireAwaitEdit[] | undefined {
  if (body.statements.length === 0 && isEmptyVoidAsync(node, ctx)) {
    const out = wrapArrowOrBlock(
      node,
      'Promise.resolve()',
      '{ return Promise.resolve(); }'
    );
    return singleReplacementEdits(body, out, ctx);
  }
  const stmt = body.statements.length === 1 ? body.statements[0] : undefined;
  return stmt === undefined
    ? undefined
    : rewritePureSingleStmt(node, body, stmt, ctx);
}

function bodyExceedsLineCap(body: ts.Block, sf: ts.SourceFile): boolean {
  const start = sf.getLineAndCharacterOfPosition(body.getStart(sf)).line;
  return sf.getLineAndCharacterOfPosition(body.getEnd()).line - start > 45;
}

function canWrapBlock(
  body: ts.Block,
  scan: BodyScan,
  target: PromiseTarget,
  sf: ts.SourceFile
): boolean {
  if (
    scan.hasFinallyWithReturn ||
    scan.hasSuper ||
    bodyExceedsLineCap(body, sf)
  )
    return false;
  return (
    blockAlwaysExits(body) || (target.isVoid && !blockEndsWithBranch(body))
  );
}

function rewritePromiseWrappedBlock(
  node: ts.FunctionLikeDeclaration,
  body: ts.Block,
  scan: BodyScan,
  ctx: RewriteCtx
): RequireAwaitEdit[] {
  const target = resolvePromiseTarget(node, ctx);
  if (target === undefined || !canWrapBlock(body, scan, target, ctx.sf))
    return [];
  const resolveName = pickResolveName(scan, body);
  if (resolveName === undefined) return [];
  const inner = applyReturnRewrites(body, scan.returns, resolveName, {
    voidPromise: target.isVoid,
    ctx,
  });
  const tag = resolveName === '' ? 'never' : target.typeArg;
  const suffix = tag === '' ? '' : `<${tag}>`;
  const out = wrapArrowOrBlock(
    node,
    `new Promise${suffix}((${resolveName}) => {${inner}})`,
    `{\n  return new Promise${suffix}((${resolveName}) => {${inner}});\n}`
  );
  return singleReplacementEdits(body, out, ctx);
}

function rewriteExpressionArrow(
  node: ts.FunctionLikeDeclaration,
  body: ts.Expression,
  ctx: RewriteCtx
): RequireAwaitEdit[] {
  const bodyType = ctx.checker.getTypeAtLocation(body);
  const exprText = body.getText(ctx.sf);
  const isVoid = (bodyType.flags & ts.TypeFlags.Void) !== 0;
  if (ctx.pure.isPureExpr(body) && !isVoid) {
    const val = ctx.pure.isPromiseLike(bodyType, ctx.checker)
      ? exprText
      : `Promise.resolve(${exprText})`;
    return singleReplacementEdits(body, val, ctx);
  }
  const target = resolvePromiseTarget(node, ctx);
  if (target === undefined) return [];
  const suffix = target.typeArg === '' ? '' : `<${target.typeArg}>`;
  const wrapped = isVoid
    ? target.isVoid
      ? `new Promise${suffix}((resolve) => { ${exprText}; resolve(); })`
      : undefined
    : `new Promise${suffix}((resolve) => { resolve(${exprText}); })`;
  return wrapped === undefined
    ? []
    : singleReplacementEdits(body, wrapped, ctx);
}

export function collectRequireAwaitEdits(
  node: ts.FunctionLikeDeclaration,
  base: RequireAwaitContext
): RequireAwaitEdit[] {
  const { sf, checker, pure } = base;
  const body = node.body;
  if (body === undefined || node.asteriskToken !== undefined) return [];
  const asyncMod = asyncModifierOf(node);
  if (asyncMod === undefined) return [];
  const scan = scanOwnBody(body);
  if (scan.hasAwait || scan.hasYieldOrArgs) return [];
  if (isTestCallbackArg(node) && node.type === undefined) {
    return [removeAsyncEdit(sf, asyncMod)];
  }
  const ctx: RewriteCtx = { sf, checker, pure, asyncMod };
  if (!ts.isBlock(body)) return rewriteExpressionArrow(node, body, ctx);
  return (
    rewritePureBlock(node, body, ctx) ??
    rewritePromiseWrappedBlock(node, body, scan, ctx)
  );
}
