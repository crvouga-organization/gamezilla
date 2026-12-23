import { present } from '@pkgs/assert-root-shared-ts/present';
import ts from 'typescript';
import {
  isDirectAssertMethodCall,
  isHotAssertReceiver,
  isTestOrFixturePath,
  lineOf,
  NARROWING_ASSERT_METHODS,
} from './dbc-ast-helpers';
import type { DbcFinding } from './dbc-rules';
import { walkAst } from './p10-walk';

function isClosedFiniteUnion(type: ts.Type): boolean {
  if (!type.isUnion() || type.types.length < 2) return false;
  return type.types.every(
    (member) =>
      member.isStringLiteral() ||
      member.isNumberLiteral() ||
      (member.flags &
        (ts.TypeFlags.BooleanLiteral |
          ts.TypeFlags.Null |
          ts.TypeFlags.Undefined)) !==
        0
  );
}

function clauseFailsClosed(clause: ts.DefaultClause): boolean {
  let fails = false;
  walkAst(clause, {
    enter: (node) => {
      if (fails) return;
      if (ts.isThrowStatement(node)) {
        fails = true;
        return;
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression)
      ) {
        const name = node.expression.name.text;
        if (name === 'never' || name === 'fail') fails = true;
      }
    },
    exit: () => undefined,
  });
  return fails;
}

type TypeQuestion = (checker: ts.TypeChecker) => readonly DbcFinding[];

function handledLiterals(
  node: ts.SwitchStatement,
  checker: ts.TypeChecker
): ReadonlySet<string> {
  const handled = new Set<string>();
  for (const clause of node.caseBlock.clauses) {
    if (!ts.isCaseClause(clause)) continue;
    const caseType = checker.getTypeAtLocation(clause.expression);
    if (caseType.isStringLiteral() || caseType.isNumberLiteral())
      handled.add(String(caseType.value));
  }
  return handled;
}

function exhaustiveSwitchQuestion(
  node: ts.SwitchStatement,
  file: ts.SourceFile
): TypeQuestion | null {
  const defaultClause = node.caseBlock.clauses.find(ts.isDefaultClause);
  if (defaultClause === undefined || clauseFailsClosed(defaultClause))
    return null;
  return (checker) => {
    const exprType = checker.getTypeAtLocation(node.expression);
    if (!isClosedFiniteUnion(exprType) || !exprType.isUnion()) return [];
    const handled = handledLiterals(node, checker);
    const allMembersHandled = exprType.types.every(
      (member) =>
        (member.isStringLiteral() || member.isNumberLiteral()) &&
        handled.has(String(member.value))
    );
    if (!allMembersHandled) return [];
    return [
      {
        rule: 'DBC-10-EXHAUSTIVE-UNION',
        line: lineOf(file, defaultClause.getStart(file)),
        message:
          'exhaustive switch default branch silently falls through instead of calling `assert.never(...)` or throwing',
      },
    ];
  };
}

function isNullishUnion(type: ts.Type): boolean {
  return (
    type.isUnion() &&
    type.types.some(
      (m) => (m.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0
    )
  );
}

function hotAssertQuestion(
  call: ts.CallExpression,
  file: ts.SourceFile
): TypeQuestion | null {
  const callee = call.expression;
  if (
    !ts.isPropertyAccessExpression(callee) ||
    !isHotAssertReceiver(callee.expression)
  ) {
    return null;
  }
  const method = callee.name.text;
  const arg0 = call.arguments[0];
  if (
    !NARROWING_ASSERT_METHODS.has(method) ||
    arg0 === undefined ||
    !ts.isIdentifier(arg0)
  ) {
    return null;
  }
  return (checker) => {
    const before = checker.getTypeAtLocation(arg0);
    const targetNullish = method === 'defined' && isNullishUnion(before);
    const targetUnknown =
      (before.flags & ts.TypeFlags.Unknown) !== 0 && method !== 'ok';
    if (!targetNullish && !targetUnknown) return [];
    return [
      {
        rule: 'DBC-10-EXHAUSTIVE-UNION',
        line: lineOf(file, call.getStart(file)),
        message: `\`hotAssert().${method}(...)\` is disabled in production and cannot soundly narrow \`${arg0.text}\`; use always-on \`assert.${method}(...)\``,
      },
    ];
  };
}

const COMPARISONS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.InKeyword,
  ts.SyntaxKind.InstanceOfKeyword,
]);

const CONNECTIVES: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
]);

function isAlwaysTypedBoolean(condition: ts.Expression): boolean {
  const parts = [condition];
  for (let at = 0; at < parts.length; at += 1) {
    const part = present(parts[at], 'parts[at]');
    if (ts.isParenthesizedExpression(part)) parts.push(part.expression);
    else if (!ts.isBinaryExpression(part)) return false;
    else if (CONNECTIVES.has(part.operatorToken.kind))
      parts.push(part.left, part.right);
    else if (!COMPARISONS.has(part.operatorToken.kind)) return false;
  }
  return true;
}

function vacuousOkQuestion(
  call: ts.CallExpression,
  file: ts.SourceFile
): TypeQuestion | null {
  if (isDirectAssertMethodCall(call)?.method !== 'ok') return null;
  const arg0 = call.arguments[0];
  if (arg0 === undefined || isAlwaysTypedBoolean(arg0)) return null;
  return (checker) => {
    const condType = checker.getTypeAtLocation(arg0);
    if (checker.typeToString(condType) !== 'true') return [];
    return [
      {
        rule: 'DBC-2-VACUOUS-ASSERT',
        line: lineOf(file, call.getStart(file)),
        message:
          'assertion predicate has static type `true` and can never fail at runtime',
      },
    ];
  };
}

function typeQuestions(file: ts.SourceFile): readonly TypeQuestion[] {
  const questions: (TypeQuestion | null)[] = [];
  walkAst(file, {
    enter: (node) => {
      if (ts.isSwitchStatement(node))
        questions.push(exhaustiveSwitchQuestion(node, file));
      if (ts.isCallExpression(node))
        questions.push(
          hotAssertQuestion(node, file),
          vacuousOkQuestion(node, file)
        );
    },
    exit: () => undefined,
  });
  return questions.filter((question) => question !== null);
}

const MAY_ASK_FOR_TYPES = /\b(?:switch|hotAssert|ok)\b/;

export function asksForTypes(path: string, text: string): boolean {
  if (isTestOrFixturePath(path) || !MAY_ASK_FOR_TYPES.test(text)) return false;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  return typeQuestions(file).length > 0;
}

export function analyzeDbcWithTypeChecker(
  file: ts.SourceFile,
  checker: ts.TypeChecker,
  path: string
): readonly DbcFinding[] {
  if (isTestOrFixturePath(path)) return [];
  return typeQuestions(file).flatMap((question) => question(checker));
}
