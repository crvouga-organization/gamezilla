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

function checkExhaustiveSwitch(
  node: ts.SwitchStatement,
  file: ts.SourceFile,
  checker: ts.TypeChecker
): readonly DbcFinding[] {
  const exprType = checker.getTypeAtLocation(node.expression);
  if (!isClosedFiniteUnion(exprType)) return [];
  const defaultClause = node.caseBlock.clauses.find(ts.isDefaultClause);
  if (defaultClause === undefined) return [];
  const handledLiterals = new Set<string>();
  for (const clause of node.caseBlock.clauses) {
    if (!ts.isCaseClause(clause)) continue;
    const caseType = checker.getTypeAtLocation(clause.expression);
    if (caseType.isStringLiteral() || caseType.isNumberLiteral()) {
      handledLiterals.add(String(caseType.value));
    }
  }
  const allMembersHandled =
    exprType.isUnion() &&
    exprType.types.every((m) => {
      if (m.isStringLiteral() || m.isNumberLiteral()) {
        return handledLiterals.has(String(m.value));
      }
      return false;
    });
  if (allMembersHandled && !clauseFailsClosed(defaultClause)) {
    return [
      {
        rule: 'DBC-10-EXHAUSTIVE-UNION',
        line: lineOf(file, defaultClause.getStart(file)),
        message:
          'exhaustive switch default branch silently falls through instead of calling `assert.never(...)` or throwing',
      },
    ];
  }
  return [];
}

function isNullishUnion(type: ts.Type): boolean {
  return (
    type.isUnion() &&
    type.types.some(
      (m) => (m.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0
    )
  );
}

function checkHotAssertNarrowing(
  call: ts.CallExpression,
  file: ts.SourceFile,
  checker: ts.TypeChecker
): readonly DbcFinding[] {
  const callee = call.expression;
  if (
    !ts.isPropertyAccessExpression(callee) ||
    !isHotAssertReceiver(callee.expression)
  ) {
    return [];
  }
  const method = callee.name.text;
  const arg0 = call.arguments[0];
  if (
    !NARROWING_ASSERT_METHODS.has(method) ||
    arg0 === undefined ||
    !ts.isIdentifier(arg0)
  ) {
    return [];
  }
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
}

function checkTypeAwareVacuousOk(
  call: ts.CallExpression,
  file: ts.SourceFile,
  checker: ts.TypeChecker
): readonly DbcFinding[] {
  const direct = isDirectAssertMethodCall(call);
  if (direct === undefined || direct.method !== 'ok') return [];
  const arg0 = call.arguments[0];
  if (arg0 === undefined) return [];
  const condType = checker.getTypeAtLocation(arg0);
  if (checker.typeToString(condType) === 'true') {
    return [
      {
        rule: 'DBC-2-VACUOUS-ASSERT',
        line: lineOf(file, call.getStart(file)),
        message:
          'assertion predicate has static type `true` and can never fail at runtime',
      },
    ];
  }
  return [];
}

export function analyzeDbcWithTypeChecker(
  file: ts.SourceFile,
  checker: ts.TypeChecker,
  path: string
): readonly DbcFinding[] {
  if (isTestOrFixturePath(path)) return [];
  const findings: DbcFinding[] = [];
  walkAst(file, {
    enter: (node) => {
      if (ts.isSwitchStatement(node)) {
        findings.push(...checkExhaustiveSwitch(node, file, checker));
      }
      if (ts.isCallExpression(node)) {
        findings.push(...checkHotAssertNarrowing(node, file, checker));
        findings.push(...checkTypeAwareVacuousOk(node, file, checker));
      }
    },
    exit: () => undefined,
  });
  return findings;
}
