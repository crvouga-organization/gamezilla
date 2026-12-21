import ts from 'typescript';
import { fileImportsPresent, isCanonicalAssertCall } from './dbc-ast-helpers';
import {
  checkAssertCallQuality,
  checkCanonicalNode,
  checkSwallowedAssert,
} from './dbc-check-calls';
import {
  checkBlockOrderingAndDuplicates,
  checkNumericAndAllocPreconditions,
  checkPostconditionPaths,
} from './dbc-check-flow';
import {
  bodyHasAssert,
  bodyMutatesThis,
  checkStatefulClass,
} from './dbc-check-state';
import type { DbcFinding } from './dbc-rules';
import { isFunctionNode } from './p10-analyze';
import { walkAst } from './p10-walk';

export type FileContractMetrics = {
  readonly path: string;
  readonly functions: number;
  readonly nonTrivialFunctions: number;
  readonly assertions: number;
  readonly statefulMethods: number;
  readonly coveredStatefulMethods: number;
};

function byLineThenRule(a: DbcFinding, b: DbcFinding): number {
  if (a.line !== b.line) return a.line - b.line;
  if (a.rule === b.rule) return 0;
  return a.rule < b.rule ? -1 : 1;
}

function collectNodeFindings(
  node: ts.Node,
  file: ts.SourceFile,
  path: string,
  hasPresentImport: boolean
): readonly DbcFinding[] {
  const findings: DbcFinding[] = [...checkCanonicalNode(node, file, path)];
  if (ts.isCallExpression(node)) {
    findings.push(
      ...checkAssertCallQuality(node, file, path, hasPresentImport)
    );
  }
  if (ts.isTryStatement(node)) {
    findings.push(...checkSwallowedAssert(node, file, path, hasPresentImport));
  }
  if (ts.isBlock(node)) {
    findings.push(
      ...checkBlockOrderingAndDuplicates(node, file, path, hasPresentImport)
    );
  }
  if (isFunctionNode(node) && node.body !== undefined) {
    findings.push(...checkNumericAndAllocPreconditions(node.body, file, path));
    if (ts.isBlock(node.body)) {
      findings.push(...checkPostconditionPaths(node.body, file, path));
    }
  }
  if (ts.isClassDeclaration(node)) {
    findings.push(...checkStatefulClass(node, file, path, hasPresentImport));
  }
  return findings;
}

export function analyzeDbc(path: string, text: string): readonly DbcFinding[] {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind
  );
  const hasPresentImport = fileImportsPresent(file);
  const findings: DbcFinding[] = [];
  walkAst(file, {
    enter: (node) => {
      findings.push(...collectNodeFindings(node, file, path, hasPresentImport));
    },
    exit: () => undefined,
  });
  return findings.sort(byLineThenRule);
}

type MetricsCounter = {
  functions: number;
  nonTrivialFunctions: number;
  assertions: number;
  statefulMethods: number;
  coveredStatefulMethods: number;
};

function tallyFunctionNode(
  node: ts.Node,
  hasPresentImport: boolean,
  counter: MetricsCounter
): void {
  if (
    (!ts.isFunctionDeclaration(node) &&
      !ts.isMethodDeclaration(node) &&
      !ts.isConstructorDeclaration(node)) ||
    node.body === undefined
  ) {
    return;
  }
  counter.functions += 1;
  if (node.body.statements.length >= 3) counter.nonTrivialFunctions += 1;
  if (
    (ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)) &&
    bodyMutatesThis(node.body)
  ) {
    counter.statefulMethods += 1;
    if (bodyHasAssert(node.body, hasPresentImport)) {
      counter.coveredStatefulMethods += 1;
    }
  }
}

export function measureFileContracts(
  path: string,
  text: string
): FileContractMetrics {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind
  );
  const hasPresentImport = fileImportsPresent(file);
  const counter: MetricsCounter = {
    functions: 0,
    nonTrivialFunctions: 0,
    assertions: 0,
    statefulMethods: 0,
    coveredStatefulMethods: 0,
  };
  walkAst(file, {
    enter: (node) => {
      if (
        ts.isCallExpression(node) &&
        isCanonicalAssertCall(node, hasPresentImport)
      ) {
        counter.assertions += 1;
      }
      tallyFunctionNode(node, hasPresentImport, counter);
    },
    exit: () => undefined,
  });
  return { path, ...counter };
}
