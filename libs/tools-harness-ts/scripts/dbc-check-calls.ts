import ts from 'typescript';
import {
  isCanonicalAssertCall,
  isDirectAssertMethodCall,
  isProdSrcPath,
  isTestOrFixturePath,
  lineOf,
} from './dbc-ast-helpers';
import { hasSideEffect, normalizeText, unwrapParens } from './dbc-expr-helpers';
import type { DbcFinding } from './dbc-rules';
import { walkAst } from './p10-walk';

const ASSERT_PKG_PREFIX = 'pkgs/assert-root-shared-ts/';
const POLYFILL_PATH = /^apps\/[^/]+\/src\/polyfill-entry\.ts$/;

const MSG_ARG_ONE = new Set([
  'ok',
  'never',
  'defined',
  'array',
  'nonEmptyArray',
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
  'notThrows',
]);

const MSG_ARG_TWO = new Set([
  'equals',
  'notEquals',
  'enum',
  'oneOf',
  'contains',
  'hasKey',
  'field',
  'instanceOf',
  'boundedLength',
  'predicate',
]);

function messageArgIndex(method: string): number | undefined {
  if (method === 'fail') return 0;
  if (MSG_ARG_ONE.has(method)) return 1;
  if (MSG_ARG_TWO.has(method)) return 2;
  return method === 'inRange' ? 3 : undefined;
}

function isLiteralExpression(node: ts.Expression): boolean {
  const inner = unwrapParens(node);
  return (
    ts.isStringLiteralLike(inner) ||
    ts.isNumericLiteral(inner) ||
    inner.kind === ts.SyntaxKind.TrueKeyword ||
    inner.kind === ts.SyntaxKind.FalseKeyword ||
    ts.isObjectLiteralExpression(inner) ||
    ts.isArrayLiteralExpression(inner)
  );
}

function isTautologicalBinary(
  node: ts.BinaryExpression,
  file: ts.SourceFile
): string | undefined {
  const op = node.operatorToken.kind;
  if (
    op === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    normalizeText(node.left, file) === normalizeText(node.right, file)
  ) {
    return 'self-equality assertion `x === x` is tautological';
  }
  if (
    op === ts.SyntaxKind.BarBarToken &&
    (unwrapParens(node.left).kind === ts.SyntaxKind.TrueKeyword ||
      unwrapParens(node.right).kind === ts.SyntaxKind.TrueKeyword)
  ) {
    return 'disjunction with `true` is tautological';
  }
  return undefined;
}

function isTautologicalCondition(
  expr: ts.Expression,
  file: ts.SourceFile
): string | undefined {
  const node = unwrapParens(expr);
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return 'tautological `true` assertion proves nothing';
  }
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.ExclamationToken &&
    unwrapParens(node.operand).kind === ts.SyntaxKind.FalseKeyword
  ) {
    return 'tautological `!false` assertion proves nothing';
  }
  return ts.isBinaryExpression(node)
    ? isTautologicalBinary(node, file)
    : undefined;
}

function isDisablingHotAsserts(node: ts.CallExpression, path: string): boolean {
  if (!ts.isIdentifier(node.expression)) return false;
  if (node.expression.text !== 'setHotAssertsEnabled') return false;
  if (path.startsWith(ASSERT_PKG_PREFIX) || POLYFILL_PATH.test(path)) {
    return false;
  }
  return (
    !isTestOrFixturePath(path) &&
    node.arguments[0]?.kind === ts.SyntaxKind.FalseKeyword
  );
}

function isNoopAssertCreation(
  receiver: ts.Expression,
  member: string,
  node: ts.CallExpression,
  path: string
): boolean {
  if (path.startsWith(ASSERT_PKG_PREFIX)) return false;
  if (!ts.isIdentifier(receiver) || receiver.text !== 'Assert') return false;
  if (member === 'noop') return true;
  const arg0 = node.arguments[0];
  return (
    member === 'withErrorMode' &&
    arg0 !== undefined &&
    ts.isStringLiteral(arg0) &&
    arg0.text === 'noop'
  );
}

function checkCanonicalCall(
  node: ts.CallExpression,
  line: number,
  path: string
): readonly DbcFinding[] {
  const findings: DbcFinding[] = [];
  if (isDisablingHotAsserts(node, path)) {
    findings.push({
      rule: 'DBC-1-CANONICAL-ASSERT',
      line,
      message:
        'disabling hot assertions is permitted only in production entry points',
    });
  }
  if (!ts.isPropertyAccessExpression(node.expression)) return findings;
  const receiver = node.expression.expression;
  const member = node.expression.name.text;
  if (
    ts.isIdentifier(receiver) &&
    receiver.text === 'console' &&
    member === 'assert'
  ) {
    findings.push({
      rule: 'DBC-1-CANONICAL-ASSERT',
      line,
      message: '`console.assert` does not enforce invariants fail-closed',
    });
  }
  if (isNoopAssertCreation(receiver, member, node, path)) {
    findings.push({
      rule: 'DBC-1-CANONICAL-ASSERT',
      line,
      message: 'creating a noop Assert bypasses runtime contract enforcement',
    });
  }
  return findings;
}

export function checkCanonicalNode(
  node: ts.Node,
  file: ts.SourceFile,
  path: string
): readonly DbcFinding[] {
  const line = lineOf(file, node.getStart(file));
  if (
    ts.isImportDeclaration(node) &&
    ts.isStringLiteral(node.moduleSpecifier) &&
    /^node:assert(?:\/strict)?$|^assert$/.test(node.moduleSpecifier.text)
  ) {
    return [
      {
        rule: 'DBC-1-CANONICAL-ASSERT',
        line,
        message: `competing assertion module \`${node.moduleSpecifier.text}\` is forbidden`,
      },
    ];
  }
  if (
    !path.startsWith(ASSERT_PKG_PREFIX) &&
    ts.isFunctionDeclaration(node) &&
    node.name !== undefined &&
    (node.name.text === 'assert' || node.name.text === 'invariant')
  ) {
    return [
      {
        rule: 'DBC-1-CANONICAL-ASSERT',
        line,
        message: `duplicate assertion primitive \`${node.name.text}\` competes with @pkgs/assert-root-shared-ts`,
      },
    ];
  }
  return ts.isCallExpression(node) ? checkCanonicalCall(node, line, path) : [];
}

function checkMessageQuality(
  call: ts.CallExpression,
  method: string,
  line: number
): readonly DbcFinding[] {
  const msgIdx = messageArgIndex(method);
  const msgArg = msgIdx === undefined ? undefined : call.arguments[msgIdx];
  if (
    msgArg !== undefined &&
    ts.isStringLiteralLike(msgArg) &&
    msgArg.text.trim().length < 3
  ) {
    return [
      {
        rule: 'DBC-2-VACUOUS-ASSERT',
        line,
        message: 'assertion message must describe the violated contract',
      },
    ];
  }
  return [];
}

function isSelfEquals(
  method: string,
  arg0: ts.Expression | undefined,
  arg1: ts.Expression | undefined,
  file: ts.SourceFile
): boolean {
  return (
    method === 'equals' &&
    arg0 !== undefined &&
    arg1 !== undefined &&
    normalizeText(arg0, file) === normalizeText(arg1, file)
  );
}

function checkDirectVacuous(
  call: ts.CallExpression,
  method: string,
  file: ts.SourceFile,
  line: number
): readonly DbcFinding[] {
  const findings: DbcFinding[] = [...checkMessageQuality(call, method, line)];
  const arg0 = call.arguments[0];
  const arg1 = call.arguments[1];
  if (method === 'ok' && arg0 !== undefined) {
    const tautology = isTautologicalCondition(arg0, file);
    if (tautology !== undefined) {
      findings.push({ rule: 'DBC-2-VACUOUS-ASSERT', line, message: tautology });
    }
  }
  if (isSelfEquals(method, arg0, arg1, file)) {
    findings.push({
      rule: 'DBC-2-VACUOUS-ASSERT',
      line,
      message: '`assert.equals(x, x, ...)` is tautological',
    });
  }
  if (method === 'defined' && arg0 !== undefined && isLiteralExpression(arg0)) {
    findings.push({
      rule: 'DBC-2-VACUOUS-ASSERT',
      line,
      message: '`assert.defined` on a literal is vacuous',
    });
  }
  return findings;
}

function sideEffectFindings(
  call: ts.CallExpression,
  line: number
): readonly DbcFinding[] {
  const findings: DbcFinding[] = [];
  for (const arg of call.arguments) {
    const effect = hasSideEffect(arg);
    if (effect !== undefined) {
      findings.push({
        rule: 'DBC-3-SIDE-EFFECT-ASSERT',
        line,
        message: `assertion argument contains a side effect (${effect})`,
      });
    }
  }
  return findings;
}

export function checkAssertCallQuality(
  call: ts.CallExpression,
  file: ts.SourceFile,
  path: string,
  hasPresentImport: boolean
): readonly DbcFinding[] {
  if (isTestOrFixturePath(path)) return [];
  const direct = isDirectAssertMethodCall(call);
  const isPresent =
    hasPresentImport &&
    ts.isIdentifier(call.expression) &&
    call.expression.text === 'present';
  if (direct === undefined && !isPresent) return [];
  const line = lineOf(file, call.getStart(file));
  const findings: DbcFinding[] = [...sideEffectFindings(call, line)];
  if (isPresent) {
    const target = call.arguments[0];
    if (target !== undefined && isLiteralExpression(target)) {
      findings.push({
        rule: 'DBC-2-VACUOUS-ASSERT',
        line,
        message: '`present()` on a non-null literal is vacuous',
      });
    }
    return findings;
  }
  if (direct !== undefined) {
    findings.push(...checkDirectVacuous(call, direct.method, file, line));
  }
  return findings;
}

export function checkSwallowedAssert(
  node: ts.TryStatement,
  file: ts.SourceFile,
  path: string,
  hasPresentImport: boolean
): readonly DbcFinding[] {
  if (!isProdSrcPath(path) || node.catchClause === undefined) return [];
  let hasAssert = false;
  walkAst(node.tryBlock, {
    enter: (inner) => {
      if (
        ts.isCallExpression(inner) &&
        isCanonicalAssertCall(inner, hasPresentImport)
      ) {
        hasAssert = true;
      }
    },
    exit: () => undefined,
  });
  if (!hasAssert) return [];
  let rethrows = false;
  walkAst(node.catchClause.block, {
    enter: (inner) => {
      if (ts.isThrowStatement(inner)) rethrows = true;
    },
    exit: () => undefined,
  });
  return rethrows
    ? []
    : [
        {
          rule: 'DBC-4-SWALLOWED-ASSERT',
          line: lineOf(file, node.catchClause.getStart(file)),
          message:
            'catch block swallows an invariant assertion inside its try block without rethrowing',
        },
      ];
}
