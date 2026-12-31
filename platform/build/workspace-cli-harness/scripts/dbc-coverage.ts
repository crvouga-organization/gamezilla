#!/usr/bin/env bun
// @io-wall-ok process
import { measureFileContracts } from './dbc-analyze';
import { isProdSrcPath } from './dbc-ast-helpers';
import { measureDbc } from './dbc-lint';
import { DBC_RULES, type DbcRuleId } from './dbc-rules';
import { P10_REPO_ROOT, readP10Sources } from './p10-sources';

export type DbcCoverageReport = {
  readonly schemaVersion: 1;
  readonly rules: readonly {
    readonly id: DbcRuleId;
    readonly title: string;
    readonly assurance: string;
    readonly limits: string;
    readonly violations: number | null;
  }[];
  readonly totalViolations: number;
  readonly diagnostics: {
    readonly prodSrcFiles: number;
    readonly prodFunctions: number;
    readonly nonTrivialFunctions: number;
    readonly totalAssertions: number;
    readonly assertionsPerNonTrivialFunction: number;
    readonly statefulMethods: number;
    readonly coveredStatefulMethods: number;
  };
};

export function measureRepositoryDbc(root = P10_REPO_ROOT): DbcCoverageReport {
  const sources = readP10Sources(root);
  const measured = measureDbc(sources);
  let prodSrcFiles = 0;
  let prodFunctions = 0;
  let nonTrivialFunctions = 0;
  let totalAssertions = 0;
  let statefulMethods = 0;
  let coveredStatefulMethods = 0;

  for (const source of sources) {
    if (!isProdSrcPath(source.path)) continue;
    prodSrcFiles += 1;
    const metrics = measureFileContracts(source.path, source.text);
    prodFunctions += metrics.functions;
    nonTrivialFunctions += metrics.nonTrivialFunctions;
    totalAssertions += metrics.assertions;
    statefulMethods += metrics.statefulMethods;
    coveredStatefulMethods += metrics.coveredStatefulMethods;
  }

  const rules = DBC_RULES.map((rule) => {
    const violations =
      rule.id === 'DBC-10-EXHAUSTIVE-UNION' ||
      rule.id === 'DBC-11-CONTRACT-REGRESSION'
        ? null
        : Object.values(measured[rule.id] ?? {}).reduce((sum, n) => sum + n, 0);
    return {
      id: rule.id,
      title: rule.title,
      assurance: rule.assurance,
      limits: rule.limits,
      violations,
    };
  });

  const totalViolations = rules.reduce(
    (sum, r) => sum + (r.violations ?? 0),
    0
  );
  const assertionsPerNonTrivialFunction =
    nonTrivialFunctions === 0
      ? 0
      : Number((totalAssertions / nonTrivialFunctions).toFixed(3));

  return {
    schemaVersion: 1,
    rules,
    totalViolations,
    diagnostics: {
      prodSrcFiles,
      prodFunctions,
      nonTrivialFunctions,
      totalAssertions,
      assertionsPerNonTrivialFunction,
      statefulMethods,
      coveredStatefulMethods,
    },
  };
}

if (import.meta.main) {
  process.stdout.write(`${JSON.stringify(measureRepositoryDbc(), null, 2)}\n`);
}
