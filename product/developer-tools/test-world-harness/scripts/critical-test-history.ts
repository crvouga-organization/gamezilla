// @io-wall-ok filesystem

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { slashPath } from '@platform/os-shared/slash-path';
import { parseJunit } from '@platform/test-runtime-shared/junit-cases';
import { testContext } from './critical-test-context';
import { count, flag, fraction, list, record, text } from './factory-samples';

export function caseOutcomes(reports: readonly string[]) {
  const cases = reports.flatMap(parseJunit);
  if (cases.length === 0) throw new Error('No critical test results');
  const ids = new Set<string>();
  for (const { file, name, line, status, suite } of cases) {
    const key = JSON.stringify([
      slashPath(text(file)).replace(/^\.\//, ''),
      text(name),
      line,
      ...(suite ? [text(suite)] : []),
    ]);
    if (ids.has(key) || status !== 'passed')
      throw new Error('Duplicated or unsuccessful critical test ' + key);
    ids.add(key);
  }
  return [...ids].sort();
}

export function requireSameCases(
  baseline: readonly string[],
  instrumented: readonly string[]
) {
  const expected = new Set(caseOutcomes(baseline));
  const observed = new Set(caseOutcomes(instrumented));
  const missing = [...expected].filter((id) => !observed.has(id));
  const extra = [...observed].filter((id) => !expected.has(id));
  if (missing.length || extra.length)
    throw new Error(
      'Instrumented test outcomes differ from baseline. ' +
        String(missing.length) +
        ' missing ' +
        (missing[0] ?? '').slice(0, 300) +
        ', ' +
        String(extra.length) +
        ' unexpected ' +
        (extra[0] ?? '').slice(0, 300)
    );
}

export type RunResult = {
  readonly coverageDir: string;
  readonly exitCode: number;
};
export function mutationReports(results: readonly RunResult[]): string[] {
  return results.flatMap((result) => {
    const path = join(result.coverageDir, 'tests.xml');
    return existsSync(path) ? [readFileSync(path, 'utf8')] : [];
  });
}

export function saveTestHistory(
  artifactDir: string,
  {
    digest,
    started,
    expected,
    validated,
  }: { digest: string; started: number; expected: number; validated: boolean },
  results: readonly RunResult[]
) {
  const reports = mutationReports(results);
  const complete =
    validated &&
    reports.length === expected &&
    results.every((result) => result.exitCode === 0);
  const { run, inputs } = testContext(digest, started);
  const cases = reports
    .flatMap(parseJunit)
    .map(({ file, name, line, status, suite }) => ({
      ...(suite ? { suite } : {}),
      file: slashPath(file).replace(/^\.\//, ''),
      name,
      line,
      status,
    }));
  const report =
    JSON.stringify({ run, inputs, started, complete, cases }) + '\n';
  const dir = join(artifactDir, '..', 'factory-metrics', 'critical-tests');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, String(started) + '-' + run + '.json');
  writeFileSync(path + '.tmp', report, { flag: 'wx' });
  renameReplacing(path + '.tmp', path);
  writeFileSync(join(artifactDir, 'test-outcomes.json'), report, {
    flag: 'wx',
  });
}

type Sample = {
  suite?: string;
  file: string;
  name: string;
  line: number | null;
  passed: number;
  failed: number;
  skipped: number;
  ambiguous: number;
};
type Group = { runs: number; tests: Map<string, Sample> };

function observations(value: unknown) {
  const cases = new Map<
    string,
    {
      file: string;
      name: string;
      line: number | null;
      status: string;
      suite?: string;
    }
  >();
  for (const row of list(value).map(record)) {
    const file = text(row['file']);
    const name = text(row['name']);
    const line = row['line'] === null ? null : count(row['line']);
    const status = text(row['status']);
    if (!['passed', 'failed', 'skipped'].includes(status))
      throw new Error('Unknown critical test outcome');
    const suite = row['suite'] === undefined ? undefined : text(row['suite']);
    const id = JSON.stringify([file, name, line, ...(suite ? [suite] : [])]);
    cases.set(id, {
      ...(suite ? { suite } : {}),
      file,
      name,
      line,
      status: cases.has(id) ? 'ambiguous' : status,
    });
  }
  return cases;
}

function observe(group: Group, value: unknown) {
  group.runs++;
  for (const [id, row] of observations(value)) {
    const sample = group.tests.get(id) ?? {
      file: row.file,
      name: row.name,
      ...(row.suite ? { suite: row.suite } : {}),
      line: row.line,
      passed: 0,
      failed: 0,
      skipped: 0,
      ambiguous: 0,
    };
    if (row.status === 'passed') sample.passed++;
    else if (row.status === 'failed') sample.failed++;
    else if (row.status === 'skipped') sample.skipped++;
    else sample.ambiguous++;
    group.tests.set(id, sample);
  }
}

function classify(groups: Map<string, Group>) {
  let repeated = 0;
  let skipped = 0;
  let ambiguous = 0;
  let missing = 0;
  let failed = 0;
  const mixed = [];
  for (const [inputs, group] of groups) {
    for (const test of group.tests.values()) {
      const measured = test.passed + test.failed;
      skipped += test.skipped;
      ambiguous += test.ambiguous;
      failed += test.failed;
      missing += group.runs - measured - test.skipped - test.ambiguous;
      if (measured > 1) repeated++;
      if (test.passed && test.failed) mixed.push({ inputs, ...test });
    }
  }
  return {
    skipped,
    ambiguous,
    missing,
    failed,
    mixed,
    mixedOutcomes: fraction(mixed.length, repeated),
  };
}

export function criticalTestMetrics(values: Iterable<unknown>) {
  const runs = new Set<string>();
  const groups = new Map<string, Group>();
  let incomplete = 0;
  for (const value of values) {
    const row = record(value);
    const run = text(row['run']);
    const inputs = text(row['inputs']);
    if (
      ![run, inputs].every((id) => /^[0-9a-f]{64}$/.test(id)) ||
      runs.has(run)
    )
      throw new Error('Invalid or duplicated critical test observation');
    runs.add(run);
    count(row['started']);
    if (!flag(row['complete'])) incomplete++;
    else if (!list(row['cases']).length)
      throw new Error('Empty completed critical test run');
    const group = groups.get(inputs) ?? {
      runs: 0,
      tests: new Map<string, Sample>(),
    };
    observe(group, row['cases']);
    groups.set(inputs, group);
  }
  return {
    runs: runs.size,
    incomplete,
    groups: groups.size,
    ...classify(groups),
  };
}
