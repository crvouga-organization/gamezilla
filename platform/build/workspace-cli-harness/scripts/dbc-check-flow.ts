import ts from 'typescript';
import {
  isCanonicalAssertCall,
  isDirectAssertMethodCall,
  isProdSrcPath,
  isTestOrFixturePath,
  lineOf,
} from './dbc-ast-helpers';
import {
  escapeRegex,
  isConstNonZeroExpr,
  isStaticBoundedLengthExpr,
  normalizeText,
  unwrapParens,
} from './dbc-expr-helpers';
import type { DbcFinding } from './dbc-rules';

type AssertedBinding = {
  readonly name: string;
  readonly line: number;
  readonly raw: string;
  readonly call: ts.CallExpression;
};

function extractAssertedBinding(
  stmt: ts.Statement,
  file: ts.SourceFile
): AssertedBinding | undefined {
  if (
    !ts.isExpressionStatement(stmt) ||
    !ts.isCallExpression(stmt.expression)
  ) {
    return undefined;
  }
  const direct = isDirectAssertMethodCall(stmt.expression);
  const arg0 = stmt.expression.arguments[0];
  if (direct === undefined || arg0 === undefined) return undefined;
  const raw = normalizeText(stmt.expression, file);
  const line = lineOf(file, stmt.getStart(file));
  if (ts.isIdentifier(arg0)) {
    return { name: arg0.text, line, raw, call: stmt.expression };
  }
  if (
    direct.method === 'ok' &&
    ts.isBinaryExpression(arg0) &&
    ts.isIdentifier(arg0.left)
  ) {
    return { name: arg0.left.text, line, raw, call: stmt.expression };
  }
  return undefined;
}

function recordUnsafeUseNode(node: ts.Node, names: Set<string>): void {
  if (
    (ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)) &&
    ts.isIdentifier(node.expression)
  ) {
    names.add(node.expression.text);
  }
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.SlashToken ||
      node.operatorToken.kind === ts.SyntaxKind.PercentToken) &&
    ts.isIdentifier(node.right)
  ) {
    names.add(node.right.text);
  }
}

function directUnsafeBindings(stmt: ts.Statement): readonly string[] {
  if (
    ts.isIfStatement(stmt) ||
    ts.isTryStatement(stmt) ||
    ts.isSwitchStatement(stmt)
  ) {
    return [];
  }
  const names = new Set<string>();
  const stack: ts.Node[] = [stmt];
  for (let step = 0; step < 512; step++) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node !== stmt && ts.isFunctionLike(node)) continue;
    recordUnsafeUseNode(node, names);
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return [...names];
}

function pairMatches(
  left: string,
  right: string,
  binding: string,
  initExpr: string
): boolean {
  return (
    (left === binding && right === initExpr) ||
    (right === binding && left === initExpr)
  );
}

function isRestatingInitializer(
  call: ts.CallExpression,
  binding: string,
  initExpr: string,
  file: ts.SourceFile
): boolean {
  const direct = isDirectAssertMethodCall(call);
  const a0 = call.arguments[0];
  if (direct === undefined || a0 === undefined) return false;
  if (direct.method === 'equals') {
    const a1 = call.arguments[1];
    return (
      a1 !== undefined &&
      pairMatches(
        normalizeText(a0, file),
        normalizeText(a1, file),
        binding,
        initExpr
      )
    );
  }
  if (
    direct.method === 'ok' &&
    ts.isBinaryExpression(a0) &&
    a0.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
  ) {
    return pairMatches(
      normalizeText(a0.left, file),
      normalizeText(a0.right, file),
      binding,
      initExpr
    );
  }
  return false;
}

function recordConstInitializers(
  stmt: ts.Statement,
  initializers: Map<string, string>,
  file: ts.SourceFile
): void {
  if (!ts.isVariableStatement(stmt)) return;
  if ((stmt.declarationList.flags & ts.NodeFlags.Const) === 0) return;
  for (const decl of stmt.declarationList.declarations) {
    if (
      ts.isIdentifier(decl.name) &&
      decl.initializer !== undefined &&
      !ts.isNumericLiteral(decl.initializer) &&
      !ts.isStringLiteralLike(decl.initializer)
    ) {
      initializers.set(decl.name.text, normalizeText(decl.initializer, file));
    }
  }
}

function isTerminator(stmt: ts.Statement): boolean {
  return (
    ts.isReturnStatement(stmt) ||
    ts.isThrowStatement(stmt) ||
    ts.isBreakStatement(stmt) ||
    ts.isContinueStatement(stmt)
  );
}

type BlockScanState = {
  readonly initializers: Map<string, string>;
  readonly seenUnsafeUse: Map<string, number>;
  previousAssertRaw: string | undefined;
  terminated: boolean;
};

function checkAssertedStatement(
  asserted: AssertedBinding,
  state: BlockScanState,
  file: ts.SourceFile
): readonly DbcFinding[] {
  const findings: DbcFinding[] = [];
  if (state.previousAssertRaw === asserted.raw) {
    findings.push({
      rule: 'DBC-2-VACUOUS-ASSERT',
      line: asserted.line,
      message: 'duplicate consecutive identical assertion',
    });
  }
  state.previousAssertRaw = asserted.raw;
  const initExpr = state.initializers.get(asserted.name);
  if (
    initExpr !== undefined &&
    isRestatingInitializer(asserted.call, asserted.name, initExpr, file)
  ) {
    findings.push({
      rule: 'DBC-2-VACUOUS-ASSERT',
      line: asserted.line,
      message:
        'assertion merely restates the initializer expression without proving an independent property',
    });
  }
  const priorUse = state.seenUnsafeUse.get(asserted.name);
  if (priorUse !== undefined && !state.initializers.has(asserted.name)) {
    findings.push({
      rule: 'DBC-5-PRECONDITION-ORDER',
      line: asserted.line,
      message: `precondition on \`${asserted.name}\` appears after \`${asserted.name}\` was already used on line ${String(priorUse)}`,
    });
  }
  return findings;
}

function isUnreachableAssertStmt(
  stmt: ts.Statement,
  hasPresentImport: boolean
): boolean {
  return (
    ts.isExpressionStatement(stmt) &&
    ts.isCallExpression(stmt.expression) &&
    isCanonicalAssertCall(stmt.expression, hasPresentImport)
  );
}

export function checkBlockOrderingAndDuplicates(
  block: ts.Block,
  file: ts.SourceFile,
  path: string,
  hasPresentImport: boolean
): readonly DbcFinding[] {
  if (isTestOrFixturePath(path)) return [];
  const findings: DbcFinding[] = [];
  const state: BlockScanState = {
    initializers: new Map(),
    seenUnsafeUse: new Map(),
    previousAssertRaw: undefined,
    terminated: false,
  };
  for (const stmt of block.statements) {
    const line = lineOf(file, stmt.getStart(file));
    if (state.terminated) {
      if (isUnreachableAssertStmt(stmt, hasPresentImport)) {
        findings.push({
          rule: 'DBC-2-VACUOUS-ASSERT',
          line,
          message: 'unreachable assertion after control-flow exit',
        });
      }
      continue;
    }
    if (isTerminator(stmt)) state.terminated = true;
    recordConstInitializers(stmt, state.initializers, file);
    const asserted = extractAssertedBinding(stmt, file);
    if (asserted !== undefined) {
      findings.push(...checkAssertedStatement(asserted, state, file));
      continue;
    }
    state.previousAssertRaw = undefined;
    for (const name of directUnsafeBindings(stmt)) {
      if (!state.seenUnsafeUse.has(name)) state.seenUnsafeUse.set(name, line);
    }
  }
  return findings;
}

function isNonValueReturn(ret: ts.ReturnStatement): boolean {
  if (ret.expression === undefined) return true;
  const inner = unwrapParens(ret.expression);
  return (
    inner.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(inner) && inner.text === 'undefined') ||
    inner.kind === ts.SyntaxKind.FalseKeyword
  );
}

function isDirectPostconditionForReturn(
  block: ts.Block,
  ret: ts.ReturnStatement,
  file: ts.SourceFile
): boolean {
  const idx = block.statements.indexOf(ret);
  if (idx <= 0 || ret.expression === undefined) return false;
  const prev = block.statements[idx - 1];
  if (
    prev === undefined ||
    !ts.isExpressionStatement(prev) ||
    !ts.isCallExpression(prev.expression)
  ) {
    return false;
  }
  if (isDirectAssertMethodCall(prev.expression) === undefined) return false;
  const returned = unwrapParens(ret.expression);
  if (!ts.isIdentifier(returned)) return false;
  const arg0 = prev.expression.arguments[0];
  return (
    arg0 !== undefined &&
    new RegExp(`\\b${escapeRegex(returned.text)}\\b`).test(
      normalizeText(arg0, file)
    )
  );
}

export function checkPostconditionPaths(
  body: ts.Block,
  file: ts.SourceFile,
  path: string
): readonly DbcFinding[] {
  if (isTestOrFixturePath(path)) return [];
  const valueReturns: {
    readonly ret: ts.ReturnStatement;
    readonly covered: boolean;
  }[] = [];
  const stack: ts.Node[] = [body];
  for (let step = 0; step < 4096; step++) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node !== body && ts.isFunctionLike(node)) continue;
    if (ts.isReturnStatement(node) && !isNonValueReturn(node)) {
      const covered =
        ts.isBlock(node.parent) &&
        isDirectPostconditionForReturn(node.parent, node, file);
      valueReturns.push({ ret: node, covered });
    }
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  if (!valueReturns.some((entry) => entry.covered)) return [];
  return valueReturns
    .filter((entry) => !entry.covered)
    .map((entry) => ({
      rule: 'DBC-6-POSTCONDITION-PATHS' as const,
      line: lineOf(file, entry.ret.getStart(file)),
      message:
        'successful return path exits without asserting the postcondition enforced on sibling return paths',
    }));
}

function arrayFromLengthInitializer(
  node: ts.CallExpression,
  file: ts.SourceFile
): ts.Expression | undefined {
  const arg0 = node.arguments[0];
  if (arg0 === undefined || !ts.isObjectLiteralExpression(arg0)) {
    return undefined;
  }
  for (const prop of arg0.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      normalizeText(prop.name, file) === 'length'
    ) {
      return prop.initializer;
    }
  }
  return undefined;
}

function isSizedNewAlloc(node: ts.Node): ts.Expression | undefined {
  if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression)) {
    return undefined;
  }
  const sized =
    node.expression.text === 'Array' || node.expression.text === 'Uint8Array';
  return sized && node.arguments?.length === 1 ? node.arguments[0] : undefined;
}

function dynamicAllocationLengthExpr(
  node: ts.Node,
  file: ts.SourceFile
): ts.Expression | undefined {
  const newArg = isSizedNewAlloc(node);
  if (newArg !== undefined) return newArg;
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression) ||
    !ts.isIdentifier(node.expression.expression)
  ) {
    return undefined;
  }
  const host = node.expression.expression.text;
  const member = node.expression.name.text;
  if (host === 'Buffer' && member === 'alloc') return node.arguments[0];
  return host === 'Array' && member === 'from'
    ? arrayFromLengthInitializer(node, file)
    : undefined;
}

function isDivisorGuarded(divisorText: string, bodyText: string): boolean {
  const esc = escapeRegex(divisorText);
  return new RegExp(
    `\\b${esc}\\s*(?:===|!==|<=|>=|<|>)\\s*0|\\b0\\s*(?:===|!==|<=|>=|<|>)\\s*${esc}|\\b(?:positive|positiveInteger|inRange|nonEmptyArray|nonEmptyString)\\s*\\(\\s*${esc}\\b|Math\\.max\\s*\\(\\s*1`
  ).test(bodyText);
}

function isAllocLengthGuarded(lenText: string, bodyText: string): boolean {
  const esc = escapeRegex(lenText);
  return new RegExp(
    `\\b(?:nonNegativeInteger|positiveInteger|inRange|boundedLength)\\s*\\(\\s*${esc}\\b|Math\\.max\\s*\\(\\s*0|Math\\.min\\s*\\(`
  ).test(bodyText);
}

function numericOrAllocFinding(
  node: ts.Node,
  bodyText: string,
  file: ts.SourceFile
): DbcFinding | undefined {
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.SlashToken ||
      node.operatorToken.kind === ts.SyntaxKind.PercentToken) &&
    !isConstNonZeroExpr(node.right)
  ) {
    const rhs = normalizeText(node.right, file);
    if (!isDivisorGuarded(rhs, bodyText)) {
      return {
        rule: 'DBC-7-NUMERIC-PRECONDITION',
        line: lineOf(file, node.getStart(file)),
        message: `division/modulo by dynamic \`${rhs}\` lacks a nonzero guard or positive assertion`,
      };
    }
  }
  const allocExpr = dynamicAllocationLengthExpr(node, file);
  if (allocExpr !== undefined && !isStaticBoundedLengthExpr(allocExpr, file)) {
    const lenText = normalizeText(allocExpr, file);
    if (!isAllocLengthGuarded(lenText, bodyText)) {
      return {
        rule: 'DBC-8-BOUNDED-ALLOCATION',
        line: lineOf(file, node.getStart(file)),
        message: `dynamic allocation of length \`${lenText}\` lacks an explicit bound assertion`,
      };
    }
  }
  return undefined;
}

export function checkNumericAndAllocPreconditions(
  body: ts.Node,
  file: ts.SourceFile,
  path: string
): readonly DbcFinding[] {
  if (!isProdSrcPath(path)) return [];
  const findings: DbcFinding[] = [];
  const bodyText = body.getText(file);
  const stack: ts.Node[] = [body];
  for (let step = 0; step < 4096; step++) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node !== body && ts.isFunctionLike(node)) continue;
    const hit = numericOrAllocFinding(node, bodyText, file);
    if (hit !== undefined) findings.push(hit);
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return findings;
}
