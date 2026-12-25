import ts from 'typescript';
import {
  isCanonicalAssertCall,
  isProdSrcPath,
  lineOf,
} from './dbc-ast-helpers';
import type { DbcFinding } from './dbc-rules';
import { walkAst } from './p10-walk';

const ASSERT_PKG_PREFIX = 'pkgs/assert-root-shared-ts/';

export function bodyMutatesThis(body: ts.Block): boolean {
  let mutates = false;
  walkAst(body, {
    enter: (node) => {
      if (mutates) return;
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.expression.kind === ts.SyntaxKind.ThisKeyword
      ) {
        mutates = true;
      }
    },
    exit: () => undefined,
  });
  return mutates;
}

export function bodyHasAssert(
  body: ts.Node,
  hasPresentImport: boolean
): boolean {
  let found = false;
  walkAst(body, {
    enter: (node) => {
      if (found) return;
      if (
        ts.isCallExpression(node) &&
        isCanonicalAssertCall(node, hasPresentImport)
      ) {
        found = true;
      }
    },
    exit: () => undefined,
  });
  return found;
}

export function checkStatefulClass(
  cls: ts.ClassDeclaration,
  file: ts.SourceFile,
  path: string,
  hasPresentImport: boolean
): readonly DbcFinding[] {
  if (!isProdSrcPath(path) || path.startsWith(ASSERT_PKG_PREFIX)) return [];
  const findings: DbcFinding[] = [];
  for (const member of cls.members) {
    if (
      (!ts.isMethodDeclaration(member) &&
        !ts.isConstructorDeclaration(member)) ||
      member.body === undefined
    ) {
      continue;
    }
    if (
      !bodyMutatesThis(member.body) ||
      bodyHasAssert(member.body, hasPresentImport)
    ) {
      continue;
    }
    const label = ts.isConstructorDeclaration(member)
      ? 'constructor'
      : member.name.getText(file);
    findings.push({
      rule: 'DBC-9-STATE-INVARIANT',
      line: lineOf(file, member.getStart(file)),
      message: `state-mutating class member \`${label}\` must assert preconditions or class invariants`,
    });
  }
  return findings;
}
