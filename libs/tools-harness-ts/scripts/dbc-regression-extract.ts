import ts from 'typescript';
import { analyzeDbc } from './dbc-analyze';
import {
  isCanonicalAssertCall,
  isDirectAssertMethodCall,
  isHotAssertReceiver,
  lineOf,
} from './dbc-ast-helpers';
import { normalizeText } from './dbc-expr-helpers';
import { isFunctionNode } from './p10-analyze';
import { walkAst } from './p10-walk';

export type AssertTier = 'crash' | 'validation' | 'hot' | 'present' | 'helper';

export type ContractAssertion = {
  readonly fnKey: string;
  readonly method: string;
  readonly tier: AssertTier;
  readonly predicate: string;
  readonly line: number;
  readonly isTautology: boolean;
};

export type RepairContext = {
  readonly lines: ReadonlySet<number>;
  readonly postconditionFns: ReadonlySet<string>;
};

const REPAIRABLE_RULES: ReadonlySet<string> = new Set([
  'DBC-1-CANONICAL-ASSERT',
  'DBC-2-VACUOUS-ASSERT',
  'DBC-3-SIDE-EFFECT-ASSERT',
  'DBC-4-SWALLOWED-ASSERT',
  'DBC-5-PRECONDITION-ORDER',
]);

function classOwnerName(node: ts.Node): string {
  return ts.isClassDeclaration(node.parent)
    ? (node.parent.name?.text ?? 'class')
    : 'class';
}

function functionKey(
  node: ts.Node,
  file: ts.SourceFile,
  parentKey: string
): string {
  if (ts.isConstructorDeclaration(node)) {
    return `${classOwnerName(node)}.constructor`;
  }
  if (ts.isMethodDeclaration(node)) {
    return `${classOwnerName(node)}.${node.name.getText(file)}`;
  }
  if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
    return node.name.text;
  }
  if (
    ts.isVariableDeclaration(node.parent) &&
    ts.isIdentifier(node.parent.name)
  ) {
    return node.parent.name.text;
  }
  return parentKey;
}

function directCallTier(callee: ts.Expression, isHot: boolean): AssertTier {
  if (isHot) return 'hot';
  const isValidation =
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    (callee.expression.text === 'validation' || callee.expression.text === 'v');
  return isValidation ? 'validation' : 'crash';
}

function classifyCall(
  call: ts.CallExpression,
  file: ts.SourceFile
): {
  readonly method: string;
  readonly tier: AssertTier;
  readonly predicate: string;
} {
  const arg0 = call.arguments[0];
  const predicate = arg0 === undefined ? '' : normalizeText(arg0, file);
  const direct = isDirectAssertMethodCall(call);
  if (direct !== undefined) {
    return {
      method: direct.method,
      tier: directCallTier(call.expression, direct.isHot),
      predicate,
    };
  }
  const name = ts.isIdentifier(call.expression)
    ? call.expression.text
    : normalizeText(call.expression, file);
  const isHotHelper =
    ts.isPropertyAccessExpression(call.expression) &&
    isHotAssertReceiver(call.expression.expression);
  const tier: AssertTier =
    name === 'present' ? 'present' : isHotHelper ? 'hot' : 'helper';
  return { method: name, tier, predicate };
}

function isSimpleFlag(expr: ts.Expression | undefined): boolean {
  return (
    expr !== undefined &&
    (ts.isIdentifier(expr) || ts.isPropertyAccessExpression(expr))
  );
}

function andParts(expr: ts.Expression, file: ts.SourceFile): readonly string[] {
  const parts: string[] = [];
  const stack: ts.Expression[] = [expr];
  for (let step = 0; step < 64 && stack.length > 0; step += 1) {
    const cur = stack.pop();
    if (cur === undefined) break;
    if (
      ts.isBinaryExpression(cur) &&
      cur.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      stack.push(cur.right, cur.left);
    } else {
      parts.push(normalizeText(cur, file));
    }
  }
  return parts;
}

function isNegatedEarlyExit(
  stmt: ts.Statement,
  target: string,
  file: ts.SourceFile
): boolean {
  if (!ts.isIfStatement(stmt) || stmt.elseStatement !== undefined) return false;
  const cond = stmt.expression;
  if (
    !ts.isPrefixUnaryExpression(cond) ||
    cond.operator !== ts.SyntaxKind.ExclamationToken
  ) {
    return false;
  }
  if (normalizeText(cond.operand, file) !== target) return false;
  const body = stmt.thenStatement;
  return (
    ts.isReturnStatement(body) ||
    ts.isThrowStatement(body) ||
    ts.isContinueStatement(body) ||
    ts.isBreakStatement(body)
  );
}

function hasPrecedingNegatedGuard(
  stmt: ts.ExpressionStatement,
  predicate: string,
  file: ts.SourceFile
): boolean {
  if (!ts.isBlock(stmt.parent)) return false;
  const idx = stmt.parent.statements.indexOf(stmt);
  const prev = idx > 0 ? stmt.parent.statements[idx - 1] : undefined;
  return prev !== undefined && isNegatedEarlyExit(prev, predicate, file);
}

function hasEnclosingIfGuard(
  stmt: ts.ExpressionStatement,
  predicate: string,
  file: ts.SourceFile
): boolean {
  let cur: ts.Node = stmt;
  for (let depth = 0; depth < 32; depth += 1) {
    if (cur.parent === undefined || isFunctionNode(cur)) return false;
    if (
      ts.isIfStatement(cur.parent) &&
      cur.parent.thenStatement === cur &&
      andParts(cur.parent.expression, file).includes(predicate)
    ) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

function isGuardedTautology(
  call: ts.CallExpression,
  method: string,
  predicate: string,
  file: ts.SourceFile
): boolean {
  if (method !== 'ok' || !isSimpleFlag(call.arguments[0])) return false;
  const stmt = call.parent;
  if (!ts.isExpressionStatement(stmt)) return false;
  return (
    hasPrecedingNegatedGuard(stmt, predicate, file) ||
    hasEnclosingIfGuard(stmt, predicate, file)
  );
}

function parseSource(path: string, text: string): ts.SourceFile {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}

export function extractContractAssertions(
  path: string,
  text: string
): readonly ContractAssertion[] {
  const file = parseSource(path, text);
  const entries: ContractAssertion[] = [];
  const fnStack: string[] = ['<module>'];
  walkAst(file, {
    enter: (node) => {
      if (isFunctionNode(node) && node.body !== undefined) {
        fnStack.push(functionKey(node, file, fnStack.at(-1) ?? '<module>'));
      }
      if (ts.isCallExpression(node) && isCanonicalAssertCall(node)) {
        const info = classifyCall(node, file);
        entries.push({
          fnKey: fnStack.at(-1) ?? '<module>',
          method: info.method,
          tier: info.tier,
          predicate: info.predicate,
          line: lineOf(file, node.getStart(file)),
          isTautology: isGuardedTautology(
            node,
            info.method,
            info.predicate,
            file
          ),
        });
      }
    },
    exit: (node) => {
      if (isFunctionNode(node) && node.body !== undefined) fnStack.pop();
    },
  });
  return entries;
}

export function listSurvivingFunctions(
  path: string,
  text: string
): ReadonlySet<string> {
  const file = parseSource(path, text);
  const fns = new Set<string>(['<module>']);
  const fnStack: string[] = ['<module>'];
  walkAst(file, {
    enter: (node) => {
      if (isFunctionNode(node) && node.body !== undefined) {
        const key = functionKey(node, file, fnStack.at(-1) ?? '<module>');
        fnStack.push(key);
        fns.add(key);
      }
    },
    exit: (node) => {
      if (isFunctionNode(node) && node.body !== undefined) fnStack.pop();
    },
  });
  return fns;
}

function isSwallowTry(
  node: ts.Node,
  swallowTries: ReadonlySet<number>,
  file: ts.SourceFile
): boolean {
  return (
    ts.isTryStatement(node) &&
    node.catchClause !== undefined &&
    swallowTries.has(lineOf(file, node.catchClause.getStart(file)))
  );
}

function recordRepairNode(input: {
  readonly node: ts.Node;
  readonly file: ts.SourceFile;
  readonly swallowDepth: number;
  readonly postLines: ReadonlySet<number>;
  readonly fnKey: string;
  readonly lines: Set<number>;
  readonly postconditionFns: Set<string>;
}): void {
  const {
    node,
    file,
    swallowDepth,
    postLines,
    fnKey,
    lines,
    postconditionFns,
  } = input;
  if (
    swallowDepth > 0 &&
    ts.isCallExpression(node) &&
    isCanonicalAssertCall(node)
  ) {
    lines.add(lineOf(file, node.getStart(file)));
  }
  if (
    ts.isReturnStatement(node) &&
    postLines.has(lineOf(file, node.getStart(file)))
  ) {
    postconditionFns.add(fnKey);
  }
}

export function repairContext(path: string, beforeText: string): RepairContext {
  const findings = analyzeDbc(path, beforeText);
  const lines = new Set<number>();
  const swallowTries = new Set<number>();
  const postLines = new Set<number>();
  for (const f of findings) {
    if (REPAIRABLE_RULES.has(f.rule)) lines.add(f.line);
    if (f.rule === 'DBC-4-SWALLOWED-ASSERT') swallowTries.add(f.line);
    if (f.rule === 'DBC-6-POSTCONDITION-PATHS') postLines.add(f.line);
  }
  const postconditionFns = new Set<string>();
  if (swallowTries.size === 0 && postLines.size === 0) {
    return { lines, postconditionFns };
  }
  const file = parseSource(path, beforeText);
  const fnStack: string[] = ['<module>'];
  let swallowDepth = 0;
  walkAst(file, {
    enter: (node) => {
      if (isFunctionNode(node) && node.body !== undefined) {
        fnStack.push(functionKey(node, file, fnStack.at(-1) ?? '<module>'));
      }
      if (isSwallowTry(node, swallowTries, file)) swallowDepth += 1;
      recordRepairNode({
        node,
        file,
        swallowDepth,
        postLines,
        fnKey: fnStack.at(-1) ?? '<module>',
        lines,
        postconditionFns,
      });
    },
    exit: (node) => {
      if (isSwallowTry(node, swallowTries, file)) swallowDepth -= 1;
      if (isFunctionNode(node) && node.body !== undefined) fnStack.pop();
    },
  });
  return { lines, postconditionFns };
}
