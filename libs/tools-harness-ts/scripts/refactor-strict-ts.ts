import ts from 'typescript';
import { walkAst } from './p10-walk';
import {
  collectRequireAwaitEdits,
  type RequireAwaitPredicates,
} from './refactor-require-await';
import {
  collectSymbolRefs,
  dropOverlappingSpanEdits,
  type ExtraHelperEdit,
  isNullishGuard,
  isWriteTarget,
} from './refactor-with-resolvers';

export function enclosingFunctionLike(
  node: ts.Node
): ts.FunctionLikeDeclaration | undefined {
  let cur: ts.Node | undefined = node.parent;
  for (let d = 0; d < 256 && cur !== undefined; d += 1) {
    if (
      ts.isFunctionDeclaration(cur) ||
      ts.isMethodDeclaration(cur) ||
      ts.isFunctionExpression(cur) ||
      ts.isArrowFunction(cur) ||
      ts.isGetAccessorDeclaration(cur) ||
      ts.isSetAccessorDeclaration(cur) ||
      ts.isConstructorDeclaration(cur)
    )
      return cur;
    cur = cur.parent;
  }
  return undefined;
}

const FRESH_LOOP_VARS = ['item', 'entry', 'element', 'value'] as const;

function hasNestedFn(node: ts.Node, root: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent;
  for (let d = 0; d < 256 && cur !== undefined && cur !== root; d += 1) {
    if (ts.isFunctionLike(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

function isWriteToTarget(
  n: ts.Node,
  target: { readonly arrText: string; readonly rootSym: ts.Symbol | undefined },
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): boolean {
  if (!isWriteTarget(n)) return false;
  if (n.getText(sf) === target.arrText) return true;
  return (
    target.rootSym !== undefined &&
    ts.isIdentifier(n) &&
    checker.getSymbolAtLocation(n) === target.rootSym
  );
}

function inspectLoopBody(
  stmt: ts.ForStatement,
  header: { readonly arrText: string; readonly arrNode: ts.Expression },
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): string | undefined {
  if (!ts.isBlock(stmt.statement)) return undefined;
  const rootSym = ts.isIdentifier(header.arrNode)
    ? checker.getSymbolAtLocation(header.arrNode)
    : undefined;
  const target = { arrText: header.arrText, rootSym };
  const used = new Set<string>([header.arrText.split('.')[0] ?? '']);
  for (const p of enclosingFunctionLike(stmt)?.parameters ?? []) {
    if (ts.isIdentifier(p.name)) used.add(p.name.text);
  }
  let mutated = false;
  walkAst(stmt.statement, {
    enter: (n) => {
      if (ts.isIdentifier(n)) used.add(n.text);
      if (isWriteToTarget(n, target, sf, checker)) mutated = true;
    },
    exit: () => undefined,
  });
  return mutated ? undefined : FRESH_LOOP_VARS.find((v) => !used.has(v));
}

function collectInlineAccesses(
  body: ts.Block,
  header: { readonly indexId: ts.Identifier; readonly arrText: string },
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): ts.ElementAccessExpression[] | undefined {
  const sym = checker.getSymbolAtLocation(header.indexId);
  const refs =
    sym === undefined
      ? []
      : collectSymbolRefs(body, sym, header.indexId, checker);
  if (refs.length === 0) return undefined;
  const accesses: ts.ElementAccessExpression[] = [];
  for (const ref of refs) {
    const a = ref.parent;
    const valid =
      ts.isElementAccessExpression(a) &&
      a.argumentExpression === ref &&
      a.expression.getText(sf) === header.arrText &&
      !isWriteTarget(a) &&
      !isNullishGuard(a) &&
      !hasNestedFn(a, body);
    if (!valid) return undefined;
    accesses.push(a);
  }
  return accesses;
}

export function inlineForOfEdits(
  stmt: ts.ForStatement,
  header: {
    readonly indexId: ts.Identifier;
    readonly arrText: string;
    readonly arrNode: ts.Expression;
  },
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): ExtraHelperEdit[] {
  if (!ts.isBlock(stmt.statement)) return [];
  const accesses = collectInlineAccesses(stmt.statement, header, sf, checker);
  const name =
    accesses === undefined
      ? undefined
      : inspectLoopBody(stmt, header, sf, checker);
  if (accesses === undefined || name === undefined) return [];
  return [
    {
      start: stmt.getStart(sf),
      end: stmt.statement.getStart(sf) + 1,
      replacement: `for (const ${name} of ${header.arrText}) {`,
      rule: 'prefer-for-of',
    },
    ...accesses.map(
      (a): ExtraHelperEdit => ({
        start: a.getStart(sf),
        end: a.getEnd(),
        replacement: name,
        rule: 'prefer-for-of',
      })
    ),
  ];
}

const ERROR_CTOR_NAMES: ReadonlySet<string> = new Set(
  'Error TypeError RangeError SyntaxError ReferenceError URIError EvalError'.split(
    ' '
  )
);

const PURE_LEAF_KINDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.BigIntLiteral,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
  ts.SyntaxKind.NullKeyword,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.RegularExpressionLiteral,
  ts.SyntaxKind.Identifier,
  ts.SyntaxKind.ThisKeyword,
]);

function pushPureCompoundChildren(
  node: ts.Expression,
  stack: ts.Expression[]
): boolean {
  if (
    ts.isPrefixUnaryExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    stack.push(
      ts.isPrefixUnaryExpression(node) ? node.operand : node.expression
    );
    return true;
  }
  if (ts.isBinaryExpression(node)) {
    stack.push(node.left, node.right);
    return true;
  }
  if (ts.isConditionalExpression(node)) {
    stack.push(node.condition, node.whenTrue, node.whenFalse);
    return true;
  }
  return false;
}

function pushObjectLiteralChildren(
  node: ts.ObjectLiteralExpression,
  stack: ts.Expression[]
): boolean {
  for (const prop of node.properties) {
    if (ts.isShorthandPropertyAssignment(prop)) continue;
    if (!ts.isPropertyAssignment(prop) || ts.isComputedPropertyName(prop.name))
      return false;
    stack.push(prop.initializer);
  }
  return true;
}

function pushPureLiteralChildren(
  node: ts.Expression,
  stack: ts.Expression[]
): boolean {
  if (ts.isTemplateExpression(node)) {
    for (const span of node.templateSpans) stack.push(span.expression);
    return true;
  }
  if (ts.isArrayLiteralExpression(node)) {
    for (const el of node.elements) {
      if (ts.isSpreadElement(el)) return false;
      stack.push(el);
    }
    return true;
  }
  return (
    ts.isObjectLiteralExpression(node) && pushObjectLiteralChildren(node, stack)
  );
}

export function isPureNonThrowingExpr(expr: ts.Expression): boolean {
  const stack: ts.Expression[] = [expr];
  for (let steps = 0; steps < 512 && stack.length > 0; steps += 1) {
    const node = stack.pop();
    if (node === undefined) return false;
    if (PURE_LEAF_KINDS.has(node.kind)) continue;
    if (pushPureCompoundChildren(node, stack)) continue;
    if (pushPureLiteralChildren(node, stack)) continue;
    return false;
  }
  return stack.length === 0;
}

function hasStringProp(
  type: ts.Type,
  name: string,
  node: ts.Node,
  checker: ts.TypeChecker
): boolean {
  const prop = checker.getPropertyOfType(type, name);
  if (prop === undefined) return false;
  const propType = checker.getTypeOfSymbolAtLocation(prop, node);
  return (propType.flags & ts.TypeFlags.StringLike) !== 0;
}

function isPureErrorExpr(
  expr: ts.Expression,
  checker: ts.TypeChecker
): boolean {
  if (
    (ts.isNewExpression(expr) || ts.isCallExpression(expr)) &&
    ts.isIdentifier(expr.expression) &&
    ERROR_CTOR_NAMES.has(expr.expression.text)
  ) {
    return (expr.arguments ?? []).every(
      (arg) => !ts.isSpreadElement(arg) && isPureNonThrowingExpr(arg)
    );
  }
  if (!isPureNonThrowingExpr(expr)) return false;
  const type = checker.getTypeAtLocation(expr);
  return (
    hasStringProp(type, 'name', expr, checker) &&
    hasStringProp(type, 'message', expr, checker)
  );
}

const UNSAFE_TYPE_FLAGS =
  ts.TypeFlags.TypeParameter |
  ts.TypeFlags.Any |
  ts.TypeFlags.Unknown |
  ts.TypeFlags.Never |
  ts.TypeFlags.Index |
  ts.TypeFlags.IndexedAccess |
  ts.TypeFlags.Conditional |
  ts.TypeFlags.Substitution;

function isRefType(type: ts.Type): type is ts.TypeReference {
  return 'target' in type && type.target !== undefined;
}

function pushUnsafeTypeChildren(
  type: ts.Type,
  checker: ts.TypeChecker,
  stack: ts.Type[]
): void {
  if (type.isUnionOrIntersection()) {
    for (const member of type.types) stack.push(member);
    return;
  }
  if (isRefType(type)) {
    for (const arg of checker.getTypeArguments(type)) stack.push(arg);
  }
}

function containsTypeParamOrUnsafe(
  type: ts.Type,
  checker: ts.TypeChecker
): boolean {
  const stack: ts.Type[] = [type];
  const seen = new Set<ts.Type>();
  for (let steps = 0; steps < 128 && stack.length > 0; steps += 1) {
    const current = stack.pop();
    if (current === undefined || seen.has(current)) continue;
    seen.add(current);
    if ((current.flags & UNSAFE_TYPE_FLAGS) !== 0) return true;
    pushUnsafeTypeChildren(current, checker, stack);
  }
  return stack.length > 0;
}

function isPromiseLikeType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const stack: ts.Type[] = [type];
  for (let steps = 0; steps < 64 && stack.length > 0; steps += 1) {
    const current = stack.pop();
    if (current === undefined) return false;
    if (
      (current.flags &
        (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !==
      0
    ) {
      return false;
    }
    if (current.isUnion()) {
      for (const member of current.types) stack.push(member);
      continue;
    }
    const thenProp = checker.getPropertyOfType(current, 'then');
    if (thenProp === undefined || thenProp.getName() !== 'then') return false;
  }
  return stack.length === 0;
}

const REQUIRE_AWAIT_PREDS: RequireAwaitPredicates = {
  isPureExpr: isPureNonThrowingExpr,
  isPureError: isPureErrorExpr,
  containsUnsafeType: containsTypeParamOrUnsafe,
  isPromiseLike: isPromiseLikeType,
};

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

function asyncModifierOf(
  node: ts.FunctionLikeDeclaration
): ts.Modifier | undefined {
  if (!ts.canHaveModifiers(node)) return undefined;
  return ts
    .getModifiers(node)
    ?.find((mod) => mod.kind === ts.SyntaxKind.AsyncKeyword);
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

function formatExtendsBases(
  stmt: ts.InterfaceDeclaration,
  sf: ts.SourceFile
): string | undefined {
  const clause = stmt.heritageClauses?.find(
    (c) => c.token === ts.SyntaxKind.ExtendsKeyword
  );
  if (clause === undefined) return '';
  if (new RegExp(`\\b${stmt.name.text}\\b`).test(clause.getText(sf))) {
    return undefined;
  }
  return `${clause.types.map((t) => t.getText(sf)).join(' & ')} & `;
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
  const bases = formatExtendsBases(stmt, sf);
  if (bases === undefined) return undefined;
  const prefix = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ? 'export type '
    : 'type ';
  const typeParams =
    stmt.typeParameters === undefined
      ? ''
      : `<${stmt.typeParameters.map((tp) => tp.getText(sf)).join(', ')}>`;
  const bracePos = sf.text.lastIndexOf('{', stmt.members.pos);
  const body = sf.text.slice(Math.max(0, bracePos), stmt.getEnd());
  return {
    start: stmt.getStart(sf),
    end: stmt.getEnd(),
    replacement: `${prefix}${stmt.name.text}${typeParams} = ${bases}${body};`,
    rule: 'consistent-type-definitions',
  };
}

function isRewritableEmptyArrow(
  node: ts.ArrowFunction,
  sf: ts.SourceFile
): boolean {
  if (/\.test\.[cm]?[jt]sx?$/.test(sf.fileName)) return false;
  if (asyncModifierOf(node) !== undefined) return false;
  if (ts.isVariableDeclaration(node.parent) && node.parent.type === undefined) {
    return false;
  }
  return ts.isBlock(node.body) && node.body.statements.length === 0;
}

function emptyArrowEdit(
  node: ts.ArrowFunction,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
): StrictTsEdit | undefined {
  if (!isRewritableEmptyArrow(node, sf)) return undefined;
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
        edits.push(
          ...collectRequireAwaitEdits(node, {
            sf,
            checker,
            pure: REQUIRE_AWAIT_PREDS,
          })
        );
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
  const kept = dropOverlappingSpanEdits(edits);
  if (kept.length === 0) return { changed: false, text: sf.text, counts: {} };
  const counts: Partial<Record<StrictTsKind, number>> = {};
  for (const edit of kept) counts[edit.rule] = (counts[edit.rule] ?? 0) + 1;
  return { changed: true, text: applyEdits(sf.text, kept), counts };
}
