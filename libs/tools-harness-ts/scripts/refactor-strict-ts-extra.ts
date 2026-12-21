import ts from 'typescript';
import { walkAst } from './p10-walk';
import { applyEdits, type SpanEdit } from './refactor-shared';
import { enclosingFunctionLike, inlineForOfEdits } from './refactor-strict-ts';
import {
  collectSymbolRefs,
  dropOverlappingSpanEdits,
  isNullishGuard,
  isWriteTarget,
  unnecessaryTypeArgsAnyEdit,
  withResolversVoidEdits,
} from './refactor-with-resolvers';

export type StrictTsExtraKind =
  | 'no-invalid-void-type'
  | 'no-unnecessary-type-arguments'
  | 'no-unnecessary-type-conversion'
  | 'no-inferrable-types'
  | 'prefer-for-of'
  | 'no-deprecated'
  | 'no-confusing-void-expression';

export type StrictTsExtraEdit = SpanEdit & {
  readonly rule: StrictTsExtraKind;
};

export type StrictTsExtraResult = {
  readonly changed: boolean;
  readonly text: string;
  readonly counts: Readonly<Partial<Record<StrictTsExtraKind, number>>>;
};

const COMPOUND_EXPR_KINDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.BinaryExpression,
  ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.YieldExpression,
  ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.PrefixUnaryExpression,
]);

const PRECEDENCE_PARENT_KINDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PropertyAccessExpression,
  ts.SyntaxKind.ElementAccessExpression,
  ts.SyntaxKind.PrefixUnaryExpression,
  ts.SyntaxKind.BinaryExpression,
  ts.SyntaxKind.CallExpression,
  ts.SyntaxKind.ConditionalExpression,
]);

const CONVERSION_FLAGS: Readonly<Record<string, ts.TypeFlags>> = {
  String: ts.TypeFlags.StringLike,
  Number: ts.TypeFlags.NumberLike,
  Boolean: ts.TypeFlags.BooleanLike,
};

function matchesPurePrimitiveFlag(
  type: ts.Type,
  expectedFlag: ts.TypeFlags
): boolean {
  const parts = type.isUnion() ? type.types : [type];
  return (
    parts.length > 0 && parts.every((part) => (part.flags & expectedFlag) !== 0)
  );
}

function needsConversionParens(arg: ts.Expression, parent: ts.Node): boolean {
  return (
    COMPOUND_EXPR_KINDS.has(arg.kind) &&
    PRECEDENCE_PARENT_KINDS.has(parent.kind)
  );
}

function isGlobalDeclaration(sym: ts.Symbol | undefined): boolean {
  const decls = sym?.declarations ?? [];
  return (
    decls.length > 0 && decls.every((d) => d.getSourceFile().isDeclarationFile)
  );
}

function isPureLiteral(expr: ts.Expression): boolean {
  return (
    ts.isStringLiteralLike(expr) ||
    ts.isNumericLiteral(expr) ||
    ts.isTemplateExpression(expr) ||
    expr.kind === ts.SyntaxKind.TrueKeyword ||
    expr.kind === ts.SyntaxKind.FalseKeyword
  );
}

function isPurePrimitiveExpr(
  expr: ts.Expression,
  checker: ts.TypeChecker
): boolean {
  if (isPureLiteral(expr)) return true;
  if (!ts.isIdentifier(expr)) return false;
  const decl = checker.getSymbolAtLocation(expr)?.declarations?.[0];
  return (
    decl !== undefined &&
    ts.isVariableDeclaration(decl) &&
    ts.isVariableDeclarationList(decl.parent) &&
    (decl.parent.flags & ts.NodeFlags.Const) !== 0 &&
    decl.initializer !== undefined &&
    isPureLiteral(decl.initializer)
  );
}

function unnecessaryConversionEdit(
  node: ts.CallExpression,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsExtraEdit | undefined {
  if (!ts.isIdentifier(node.expression) || node.arguments.length !== 1) {
    return undefined;
  }
  const flag = CONVERSION_FLAGS[node.expression.text];
  const arg = node.arguments[0];
  if (flag === undefined || arg === undefined || ts.isSpreadElement(arg)) {
    return undefined;
  }
  if (
    !isGlobalDeclaration(checker.getSymbolAtLocation(node.expression)) ||
    !isPurePrimitiveExpr(arg, checker) ||
    !matchesPurePrimitiveFlag(checker.getTypeAtLocation(arg), flag)
  ) {
    return undefined;
  }
  const raw = arg.getText(sf);
  return {
    start: node.getStart(sf),
    end: node.getEnd(),
    replacement: needsConversionParens(arg, node.parent) ? `(${raw})` : raw,
    rule: 'no-unnecessary-type-conversion',
  };
}

function isMatchingPrimitiveLiteral(
  init: ts.Expression,
  typeKind: ts.SyntaxKind
): boolean {
  if (typeKind === ts.SyntaxKind.BooleanKeyword) {
    return (
      init.kind === ts.SyntaxKind.TrueKeyword ||
      init.kind === ts.SyntaxKind.FalseKeyword
    );
  }
  if (typeKind === ts.SyntaxKind.NumberKeyword) {
    return (
      ts.isNumericLiteral(init) ||
      (ts.isPrefixUnaryExpression(init) &&
        init.operator === ts.SyntaxKind.MinusToken &&
        ts.isNumericLiteral(init.operand))
    );
  }
  return (
    typeKind === ts.SyntaxKind.StringKeyword &&
    (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))
  );
}

function isInCallContext(node: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent;
  for (let depth = 0; depth < 6 && cur !== undefined; depth += 1) {
    if (ts.isCallExpression(cur) || ts.isNewExpression(cur)) return true;
    if (ts.isFunctionDeclaration(cur) || ts.isMethodDeclaration(cur)) {
      return false;
    }
    cur = cur.parent;
  }
  return false;
}

function isLockedInferrableNode(
  node: ts.ParameterDeclaration | ts.PropertyDeclaration
): boolean {
  if (ts.isPropertyDeclaration(node)) {
    return (ts.getModifiers(node) ?? []).some(
      (m) => m.kind === ts.SyntaxKind.ReadonlyKeyword
    );
  }
  if (node.questionToken !== undefined) return true;
  return (
    (ts.isArrowFunction(node.parent) || ts.isFunctionExpression(node.parent)) &&
    isInCallContext(node.parent)
  );
}

function inferrableTypeEdit(
  node: ts.ParameterDeclaration | ts.PropertyDeclaration
): StrictTsExtraEdit | undefined {
  if (
    isLockedInferrableNode(node) ||
    node.type === undefined ||
    node.initializer === undefined ||
    !isMatchingPrimitiveLiteral(node.initializer, node.type.kind)
  ) {
    return undefined;
  }
  return {
    start: node.name.getEnd(),
    end: node.type.getEnd(),
    replacement: '',
    rule: 'no-inferrable-types',
  };
}

function isPureVoidType(type: ts.Type): boolean {
  return (
    !type.isUnion() &&
    (type.flags & ts.TypeFlags.Void) !== 0 &&
    (type.flags &
      (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) ===
      0
  );
}

function isTypeRef(type: ts.Type): type is ts.TypeReference {
  return 'target' in type && type.target !== undefined;
}

function returnsVoidOrAsyncVoid(
  fn: ts.FunctionLikeDeclaration,
  checker: ts.TypeChecker
): boolean {
  if (ts.isSetAccessorDeclaration(fn) || ts.isConstructorDeclaration(fn)) {
    return true;
  }
  const ret = checker.getSignatureFromDeclaration(fn)?.getReturnType();
  if (ret === undefined) return false;
  if (isPureVoidType(ret)) return true;
  const isAsync = (ts.getModifiers(fn) ?? []).some(
    (m) => m.kind === ts.SyntaxKind.AsyncKeyword
  );
  if (!isAsync || !isTypeRef(ret)) return false;
  const arg0 = checker.getTypeArguments(ret)[0];
  return arg0 !== undefined && isPureVoidType(arg0);
}

function confusingVoidReturnEdit(
  node: ts.ReturnStatement,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsExtraEdit | undefined {
  if (node.expression === undefined) return undefined;
  if (!isPureVoidType(checker.getTypeAtLocation(node.expression))) {
    return undefined;
  }
  const fn = enclosingFunctionLike(node);
  if (fn === undefined || !returnsVoidOrAsyncVoid(fn, checker)) {
    return undefined;
  }
  const exprText = node.expression.getText(sf);
  const isTrailing =
    node.parent === fn.body &&
    ts.isBlock(node.parent) &&
    node.parent.statements.at(-1) === node;
  const replacement = isTrailing
    ? `${exprText};`
    : ts.isBlock(node.parent)
      ? `${exprText}; return;`
      : `{ ${exprText}; return; }`;
  return {
    start: node.getStart(sf),
    end: node.getEnd(),
    replacement,
    rule: 'no-confusing-void-expression',
  };
}

const ZOD_METHODS: ReadonlySet<string> = new Set(['email', 'url', 'uuid']);

function zodDeprecatedEdit(
  node: ts.CallExpression,
  sf: ts.SourceFile
): StrictTsExtraEdit | undefined {
  if (!ts.isPropertyAccessExpression(node.expression)) return undefined;
  const method = node.expression.name.text;
  const inner = node.expression.expression;
  if (
    !ZOD_METHODS.has(method) ||
    !ts.isCallExpression(inner) ||
    inner.arguments.length !== 0
  )
    return undefined;
  const ex = inner.expression;
  const ok =
    ts.isPropertyAccessExpression(ex) &&
    ex.name.text === 'string' &&
    ts.isIdentifier(ex.expression) &&
    ex.expression.text === 'z';
  return ok
    ? {
        start: inner.getStart(sf),
        end: node.expression.getEnd(),
        replacement: `z.${method}`,
        rule: 'no-deprecated',
      }
    : undefined;
}

function readZeroInitIndex(stmt: ts.ForStatement): ts.Identifier | undefined {
  const init = stmt.initializer;
  if (
    init === undefined ||
    !ts.isVariableDeclarationList(init) ||
    init.declarations.length !== 1
  ) {
    return undefined;
  }
  const decl = init.declarations[0];
  if (
    decl === undefined ||
    !ts.isIdentifier(decl.name) ||
    decl.initializer === undefined ||
    !ts.isNumericLiteral(decl.initializer) ||
    decl.initializer.text !== '0'
  ) {
    return undefined;
  }
  return decl.name;
}

function isSimpleIncrement(
  inc: ts.Expression | undefined,
  idx: string,
  sf: ts.SourceFile
): boolean {
  if (inc === undefined) return false;
  const incText = inc.getText(sf).replace(/\s+/g, '');
  return (
    incText === `${idx}++` || incText === `++${idx}` || incText === `${idx}+=1`
  );
}

function readLengthTarget(
  cond: ts.Expression | undefined,
  idx: string
): ts.Expression | undefined {
  if (
    cond === undefined ||
    !ts.isBinaryExpression(cond) ||
    cond.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
    !ts.isIdentifier(cond.left) ||
    cond.left.text !== idx ||
    !ts.isPropertyAccessExpression(cond.right) ||
    cond.right.name.text !== 'length'
  ) {
    return undefined;
  }
  const arr = cond.right.expression;
  return ts.isIdentifier(arr) || ts.isPropertyAccessExpression(arr)
    ? arr
    : undefined;
}

function matchSimpleForHeader(
  stmt: ts.ForStatement,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
):
  | {
      readonly indexId: ts.Identifier;
      readonly arrText: string;
      readonly arrNode: ts.Expression;
    }
  | undefined {
  const indexId = readZeroInitIndex(stmt);
  if (indexId === undefined) return undefined;
  if (!isSimpleIncrement(stmt.incrementor, indexId.text, sf)) return undefined;
  const arr = readLengthTarget(stmt.condition, indexId.text);
  if (arr === undefined) return undefined;
  const arrType = checker.getTypeAtLocation(arr);
  return checker.isArrayType(arrType) || checker.isTupleType(arrType)
    ? { indexId, arrText: arr.getText(sf), arrNode: arr }
    : undefined;
}

function firstConstItemDecl(
  body: ts.Block,
  access: ts.ElementAccessExpression
): { readonly stmt: ts.Statement; readonly name: ts.Identifier } | undefined {
  const firstStmt = body.statements[0];
  if (
    firstStmt === undefined ||
    !ts.isVariableStatement(firstStmt) ||
    firstStmt.declarationList.declarations.length !== 1 ||
    (firstStmt.declarationList.flags & ts.NodeFlags.Const) === 0
  ) {
    return undefined;
  }
  const itemDecl = firstStmt.declarationList.declarations[0];
  return itemDecl !== undefined &&
    ts.isIdentifier(itemDecl.name) &&
    itemDecl.initializer === access
    ? { stmt: firstStmt, name: itemDecl.name }
    : undefined;
}

function singleIndexedAccess(
  body: ts.Block,
  header: { readonly indexId: ts.Identifier; readonly arrText: string },
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): ts.ElementAccessExpression | undefined {
  const sym = checker.getSymbolAtLocation(header.indexId);
  if (sym === undefined) return undefined;
  const refs = collectSymbolRefs(body, sym, header.indexId, checker);
  const ref = refs.length === 1 ? refs[0] : undefined;
  const access = ref?.parent;
  if (ref === undefined || access === undefined) return undefined;
  if (
    !ts.isElementAccessExpression(access) ||
    access.argumentExpression !== ref ||
    access.expression.getText(sf) !== header.arrText
  ) {
    return undefined;
  }
  return isWriteTarget(access) || isNullishGuard(access) ? undefined : access;
}

function preferForOfEdits(
  stmt: ts.ForStatement,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsExtraEdit[] {
  const header = matchSimpleForHeader(stmt, sf, checker);
  if (header === undefined || !ts.isBlock(stmt.statement)) return [];
  const access = singleIndexedAccess(stmt.statement, header, sf, checker);
  const item =
    access === undefined
      ? undefined
      : firstConstItemDecl(stmt.statement, access);
  if (item === undefined) {
    return inlineForOfEdits(stmt, header, sf, checker);
  }
  const itemSym = checker.getSymbolAtLocation(item.name);
  if (itemSym === undefined) return [];
  if (
    collectSymbolRefs(stmt.statement, itemSym, item.name, checker).some(
      isNullishGuard
    )
  ) {
    return [];
  }
  return [
    {
      start: stmt.getStart(sf),
      end: stmt.statement.getStart(sf) + 1,
      replacement: `for (const ${item.name.text} of ${header.arrText}) {`,
      rule: 'prefer-for-of',
    },
    {
      start: item.stmt.getFullStart(),
      end: item.stmt.getEnd(),
      replacement: '',
      rule: 'prefer-for-of',
    },
  ];
}

function collectCallEdits(
  node: ts.CallExpression,
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  edits: StrictTsExtraEdit[]
): void {
  const resolvers = withResolversVoidEdits(node, sf, checker);
  if (resolvers.length > 0) {
    edits.push(...resolvers);
    return;
  }
  const targs = unnecessaryTypeArgsAnyEdit(node, sf, checker);
  if (targs !== undefined) edits.push(targs);
  const conv = unnecessaryConversionEdit(node, sf, checker);
  if (conv !== undefined) edits.push(conv);
  const zod = zodDeprecatedEdit(node, sf);
  if (zod !== undefined) edits.push(zod);
}

function singleNodeExtraEdit(
  node: ts.Node,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsExtraEdit | undefined {
  return ts.isTypeReferenceNode(node) || ts.isNewExpression(node)
    ? unnecessaryTypeArgsAnyEdit(node, sf, checker)
    : ts.isReturnStatement(node)
      ? confusingVoidReturnEdit(node, sf, checker)
      : ts.isParameter(node) || ts.isPropertyDeclaration(node)
        ? inferrableTypeEdit(node)
        : undefined;
}

function visitExtraNode(
  node: ts.Node,
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  edits: StrictTsExtraEdit[]
): void {
  if (ts.isCallExpression(node)) {
    collectCallEdits(node, sf, checker, edits);
    return;
  }
  if (ts.isForStatement(node)) {
    edits.push(...preferForOfEdits(node, sf, checker));
    return;
  }
  const edit = singleNodeExtraEdit(node, sf, checker);
  if (edit !== undefined) edits.push(edit);
}

export function collectStrictTsExtraEdits(
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): readonly StrictTsExtraEdit[] {
  const edits: StrictTsExtraEdit[] = [];
  walkAst(sf, {
    enter: (node) => visitExtraNode(node, sf, checker, edits),
    exit: () => undefined,
  });
  return dropOverlappingSpanEdits(edits);
}

export function refactorStrictTsExtraSourceFile(
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsExtraResult {
  const kept = collectStrictTsExtraEdits(sf, checker);
  if (kept.length === 0) return { changed: false, text: sf.text, counts: {} };
  const counts: Partial<Record<StrictTsExtraKind, number>> = {};
  for (const edit of kept) counts[edit.rule] = (counts[edit.rule] ?? 0) + 1;
  return { changed: true, text: applyEdits(sf.text, kept), counts };
}
