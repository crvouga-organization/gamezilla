import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { createCoverageMap } from 'istanbul-lib-coverage';
import { createInstrumenter } from 'istanbul-lib-instrument';
import { dependencyInputs } from './critical-dependencies';
import { criticalInstrumenter } from './critical-instrumenter';
import { assertCriticalManifest, mergeExecution } from './critical-measures';
import {
  caseOutcomes,
  criticalTestMetrics,
  requireSameCases,
  saveTestHistory,
} from './critical-test-history';
import {
  distribute,
  measureShards,
  scheduleCoverage,
  verifyShard,
  workerBudget,
} from './critical-workers';

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function load(root: string, manifest: string) {
  return spawnSync(
    process.execPath,
    [
      'test',
      '--preload',
      join(import.meta.dirname, 'critical-preload.ts'),
      './input.test.ts',
    ],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 5000,
      env: {
        ...process.env,
        CRITICAL_ROOT: root,
        CRITICAL_OUTPUT: join(root, 'report.jsonl'),
        CRITICAL_MANIFEST: manifest,
        CRITICAL_PACKAGES: 'fixture',
      },
    }
  );
}

test('instrumentation requires the original manifest and source bytes for every measured import', () => {
  const root = mkdtempSync(join(tmpdir(), 'preload-proof-'));
  try {
    const key = 'fixture/src/input.ts';
    mkdirSync(join(root, 'fixture/src'), { recursive: true });
    writeFileSync(join(root, key), 'export const measured = false;');
    writeFileSync(
      join(root, 'input.test.ts'),
      "import {expect,test} from 'bun:test'; import {measured} from './fixture/src/input'; test('measured',()=>expect(measured).toBe(true));"
    );
    const source = 'export const measured = true;';
    const id = digest(source);
    const index = join(root, 'index.json');
    const manifest = JSON.stringify({ [key]: id });
    writeFileSync(index, manifest);
    writeFileSync(join(root, id), source);
    const good = load(root, digest(manifest));
    expect(good.status, good.stderr).toBe(0);
    writeFileSync(join(root, id), source + ' ');
    const corrupt = load(root, digest(manifest));
    expect(corrupt.status).toBe(1);
    expect(corrupt.stderr).toContain('Instrumented source changed');
    writeFileSync(index, '{}');
    const stale = load(root, digest(manifest));
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('Instrumented source changed');
    const missing = load(root, digest('{}'));
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('Missing coverage input');
    expect(load(root, '').stderr).toContain(
      'Missing instrumented source digest'
    );
  } finally {
    removeTree(root);
  }
});

test('execution counters are attributed only to the original source positions and counter identities', () => {
  const tool = createInstrumenter();
  const key = 'src/price.ts';
  tool.instrumentSync(
    'export function charge(paid) {return paid ? 0 : 1}',
    key
  );
  const row = tool.lastFileCoverage();
  const input = { ...row, hash: 'known' };
  const map = createCoverageMap();
  map.addFileCoverage(row);
  const file = map.fileCoverageFor(key);
  for (const invalid of [
    null,
    [],
    { ...input, path: 'other' },
    { ...input, hash: 'old' },
    ...['statementMap', 'branchMap', 'fnMap', 's', 'b', 'f'].map((field) => ({
      ...input,
      [field]: {},
    })),
    ...[-1, 0.5, null, Number.MAX_SAFE_INTEGER + 1, '1'].map((count) => ({
      ...input,
      s: { 0: count },
    })),
    { ...input, s: { 1: 1 } },
    { ...input, s: { 0: 1, 1: 1 } },
    { ...input, b: { 0: [1] } },
    { ...input, b: { 0: [1, -1] } },
    { ...input, b: { 0: [0, 1, 2] } },
  ])
    expect(() => mergeExecution(file, 'known', invalid)).toThrow();
  const fresh = createCoverageMap();
  tool.instrumentSync(
    'export function charge(paid) {return paid ? 0 : 1}',
    key
  );
  fresh.addFileCoverage(tool.lastFileCoverage());
  const output = fresh.fileCoverageFor(key);
  const actual = { ...input, s: { 0: 1 }, b: { 0: [1, 0] }, f: { 0: 1 } };
  mergeExecution(output, 'known', actual);
  mergeExecution(output, 'known', actual);
  expect(output.s).toEqual({ 0: 2 });
  expect(output.f).toEqual({ 0: 2 });
  expect(output.b).toEqual({ 0: [2, 0] });
});

test('the exact critical manifest cannot conceal extra commands or lifecycle hooks', () => {
  const name = '@libs/rules-shared-ts';
  const scripts = { test: 'bun test tests' };
  expect(() => assertCriticalManifest({ name, scripts }, name)).not.toThrow();
  for (const patch of [
    { test: 'true && bun test tests' },
    { test: 'bun test tests && true' },
    { test: 'bun test tests --only' },
    { pretest: 'true' },
    { posttest: 'true' },
  ])
    expect(() =>
      assertCriticalManifest({ name, scripts: { ...scripts, ...patch } }, name)
    ).toThrow();
  expect(() =>
    assertCriticalManifest({ name: '@libs/alias-shared-ts', scripts }, name)
  ).toThrow();
});

test('a critical case must be unique and pass in each execution', () => {
  const item = '<testcase file="./suite.test.ts" name="same" line="11"/>';
  const second = item.replace('11', '19');
  expect(caseOutcomes([item, second])).toEqual(caseOutcomes([second, item]));
  expect(caseOutcomes([item])).not.toEqual(caseOutcomes([second]));
  requireSameCases([item + second], [second, item]);
  expect(() => requireSameCases([item, second], [item])).toThrow(
    '1 missing ["suite.test.ts","same",19]'
  );
  expect(() => requireSameCases([item], [second])).toThrow(
    '1 unexpected ["suite.test.ts","same",19]'
  );
  expect(() => requireSameCases([item], [item, item])).toThrow('Duplicated');
  for (const reports of [
    [],
    [item, item],
    [item, item.replace('./', '')],
    [item.replace('/>', '><skipped/></testcase>')],
    [item.replace('/>', '><failure/></testcase>')],
  ])
    expect(() => caseOutcomes(reports)).toThrow();
});

test('the local and exported test history omit failure text and preserve incomplete executions', () => {
  const root = mkdtempSync(join(tmpdir(), 'test-history-'));
  try {
    const coverageDir = join(root, 'coverage');
    mkdirSync(coverageDir);
    writeFileSync(
      join(coverageDir, 'tests.xml'),
      '<testcase file="suite.test.ts" name="one" line="42"><failure>private details</failure></testcase>'
    );
    saveTestHistory(
      coverageDir,
      {
        digest: digest('fixture'),
        started: 100,
        expected: 2,
        validated: false,
      },
      [{ coverageDir, exitCode: 1 }]
    );
    const file = readFileSync(join(coverageDir, 'test-outcomes.json'), 'utf8');
    expect(file).not.toContain('private details');
    const folder = join(root, 'factory-metrics/critical-tests');
    const files = readdirSync(folder);
    expect(files).toHaveLength(1);
    expect(readFileSync(join(folder, files[0] ?? ''), 'utf8')).toEqual(file);
    expect(criticalTestMetrics([JSON.parse(file)])).toMatchObject({
      runs: 1,
      incomplete: 1,
      failed: 1,
      mixedOutcomes: { rate: null },
    });
  } finally {
    removeTree(root);
  }
});

test('a passing rerun cannot mask earlier failures and different inputs are not repetitions', () => {
  const item = {
    file: 'suite.test.ts',
    name: 'one',
    line: 24,
    status: 'passed',
  };
  const absent = { ...item, name: 'absent' };
  const skipped = { ...item, name: 'skipped', status: 'skipped' };
  const first = {
    run: digest('one'),
    inputs: digest('source'),
    started: 1,
    complete: false,
    cases: [{ ...item, status: 'failed' }, absent, skipped, skipped],
  };
  const second = {
    ...first,
    run: digest('two'),
    started: 2,
    cases: [item, skipped],
  };
  const third = {
    ...second,
    run: digest('three'),
    inputs: digest('changed'),
    cases: [absent],
  };
  expect(criticalTestMetrics([first, second, third])).toMatchObject({
    incomplete: 3,
    groups: 2,
    skipped: 1,
    missing: 1,
    ambiguous: 1,
    failed: 1,
    mixedOutcomes: { matched: 1, total: 1, rate: 1 },
    mixed: [
      {
        file: item.file,
        name: item.name,
        line: item.line,
        failed: 1,
        passed: 1,
      },
    ],
  });
  for (const invalid of [
    first,
    { ...second, cases: [], complete: true },
    { ...second, cases: [{ ...item, status: 'flaky' }] },
    { ...second, inputs: '' },
  ])
    expect(() => criticalTestMetrics([first, invalid])).toThrow();
});

test('critical coverage respects a shared process and memory budget', async () => {
  const gib = 1024 ** 3;
  expect(workerBudget(4, 16 * gib, {})).toBe(4);
  expect(workerBudget(8, 12 * gib, {})).toBe(2);
  expect(workerBudget(8, 16 * gib, { VERIFY_TEST_CONCURRENCY: '1' })).toBe(1);
  expect(workerBudget(1, gib, {})).toBe(1);
  for (const bad of [0, -1, Infinity, 0.5])
    expect(() => workerBudget(bad, 16 * gib, {})).toThrow();
  for (const capacity of [1, 2, 3, 4, 8]) {
    for (const jobs of [1, 2, 4]) {
      let live = 0;
      let peak = 0;
      const task = async (width: number) => {
        live += width;
        peak = Math.max(peak, live);
        await Promise.resolve();
        live -= width;
        return width;
      };
      const runs = await scheduleCoverage(jobs, task, task, capacity);
      expect(runs.map((item) => item.status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
      expect(peak).toBe(Math.min(jobs + 2, capacity));
      expect(live).toBe(0);
      peak = 0;
      await scheduleCoverage(jobs, task, undefined, capacity);
      expect(peak).toBe(Math.min(jobs, capacity));
    }
  }
});

test('critical partitions assign every package once and separate expensive campaigns', () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  const weight = (pkg: string) => (pkg === 'b' || pkg === 'd' ? 100 : 1);
  expect(distribute(names, 1, weight)).toEqual([names]);
  const shards = distribute(names, 2, weight);
  expect(shards.flat().sort()).toEqual(names);
  expect(
    shards.map((group) => group.filter((pkg) => weight(pkg) === 100).length)
  ).toEqual([1, 1]);
  expect(distribute(['a'], 2, weight)).toEqual([['a']]);
  for (const group of [[], ['a', 'b', 'a']])
    expect(() => distribute(group, 2, weight)).toThrow();
  expect(() => distribute(names, 2, () => Number.NaN)).toThrow();
  expect(() => distribute(names, 0, weight)).toThrow();
});

test('a critical worker must report its assigned packages and no other cases', () => {
  const packages = ['libs/a', 'libs/b'];
  const a = '<testcase file="./libs/a/tests/a.test.ts" name="first"/>';
  const b = '<testcase file="libs/b/tests/b.test.ts" name="second"/>';
  verifyShard(packages, a + b);
  for (const invalid of [
    '',
    a,
    b,
    a + b.replace('libs/b', 'libs/other'),
    a + b.replace('/tests/', '/scripts/'),
    a + b.replace('b.test.ts', '../a.test.ts'),
    a + b.replace('/>', '><skipped/></testcase>'),
    a + b.replace('/>', '><failure/></testcase>'),
  ])
    expect(() => verifyShard(packages, invalid)).toThrow();
});

test('passed baseline cases do not certify missing instrumented evidence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'critical-abort-'));
  try {
    const coverageDir = join(dir, 'coverage');
    mkdirSync(coverageDir);
    writeFileSync(
      join(coverageDir, 'tests.xml'),
      '<testcase file="suite.test.ts" name="one"/>'
    );
    saveTestHistory(
      coverageDir,
      { digest: digest('test'), started: 1, expected: 1, validated: false },
      [{ coverageDir, exitCode: 0 }]
    );
    const data: unknown = JSON.parse(
      readFileSync(join(coverageDir, 'test-outcomes.json'), 'utf8')
    );
    expect(criticalTestMetrics([data])).toMatchObject({
      runs: 1,
      incomplete: 1,
      failed: 0,
    });
  } finally {
    removeTree(dir);
  }
});

test('coverage inputs include shared runtime dependencies and direct test tooling exactly once', () => {
  const root = mkdtempSync(join(tmpdir(), 'dependency-proof-'));
  try {
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ workspaces: ['libs/*', 'pkgs/*'] })
    );
    const manifest = (name: string, extra: Record<string, unknown>) => {
      const dir = join(root, name.slice(1));
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ name, ...extra })
      );
    };
    const target = '@libs/target';
    const shared = '@pkgs/shared';
    const tool = '@pkgs/test';
    const data = '@libs/data';
    const inputs = () => dependencyInputs(root, [target]);
    manifest(target, {
      devDependencies: { [tool]: 'workspace:*' },
      dependencies: { [shared]: '*', external: '1.0.0' },
    });
    manifest(tool, { peerDependencies: { [shared]: '*' } });
    manifest(shared, { optionalDependencies: { [data]: 'workspace:*' } });
    expect(inputs).toThrow();
    manifest(data, { dependencies: { [shared]: '*' } });
    expect(inputs()).toEqual([
      'libs/data',
      'libs/target',
      'pkgs/shared',
      'pkgs/test',
    ]);
    manifest(data, { name: shared });
    expect(inputs).toThrow('Duplicate workspace name');
    manifest(data, { dependencies: [] });
    expect(inputs).toThrow('Invalid critical dependency manifest');
    manifest(data, { dependencies: { '@libs/../wrong': '*' } });
    expect(inputs).toThrow('Invalid critical dependency');
  } finally {
    removeTree(root);
  }
});

test('instrumented workers record imports belonging to other test partitions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cross-package-proof-'));
  try {
    const loader = join(
      root,
      'product/developer-tools/test-world-harness/scripts'
    );
    mkdirSync(loader, { recursive: true });
    writeFileSync(
      join(loader, 'critical-preload.ts'),
      'import ' +
        JSON.stringify(join(import.meta.dirname, 'critical-preload.ts')) +
        ';'
    );
    const packages = ['libs/left', 'libs/right'];
    const key = 'libs/right/src/shared.ts';
    const instrumented = createInstrumenter().instrumentSync(
      'export const value = 7;',
      key
    );
    const manifest = JSON.stringify({ [key]: digest(instrumented) });
    writeFileSync(join(root, 'index.json'), manifest);
    writeFileSync(join(root, digest(instrumented)), instrumented);
    mkdirSync(join(root, 'libs/right/src'), { recursive: true });
    writeFileSync(join(root, key), 'export const value = 0;');
    for (const pkg of packages) {
      const dir = join(root, pkg, 'tests');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'value.test.ts'),
        "import {test,expect} from 'bun:test';import {value} from '../../right/src/shared';test('shared',()=>expect(value).toBe(7));"
      );
    }
    const width = Math.min(2, workerBudget());
    const runs = await measureShards({
      root,
      dir: root,
      packages,
      digest: digest(manifest),
      width,
    });
    expect(runs).toHaveLength(width);
    expect(caseOutcomes(runs.map((run) => run.xml))).toHaveLength(2);
    const records = runs.flatMap((run) =>
      readFileSync(run.output, 'utf8').trim().split('\n')
    );
    expect(records).toHaveLength(2);
    for (const record of records)
      expect(JSON.parse(record)).toMatchObject({ [key]: { s: { '0': 1 } } });
  } finally {
    removeTree(root);
  }
});

test('instrumentation preserves the declaration lines of shared contract tests', () => {
  const code = [
    "import {test} from 'bun:test';",
    'export function register() {',
    "  test('first', () => { const n=1; if(n) return; });",
    '',
    "  test('second', () => {});",
    '}',
  ];
  const compiled = criticalInstrumenter()
    .instrumentSync(code.join('\n'), 'shared-contract.ts')
    .split('\n');
  expect(compiled[2]).toContain("test('first'");
  expect(compiled[4]).toContain("test('second'");
});

test('parameterized suites preserve distinct identities across instrumentation and history', () => {
  const item =
    '<testcase file="suite.test.ts" name="motion" classname="pong" line="11"/>';
  const second = item.replace('pong', 'light-cycles');
  expect(caseOutcomes([item, second])).toHaveLength(2);
  expect(() => requireSameCases([item], [second])).toThrow('1 missing');
  expect(() => requireSameCases([item, second], [second, second])).toThrow(
    'Duplicated'
  );
  const row = { file: 'a.ts', name: 'motion', line: 11, status: 'passed' };
  const cases = ['pong', 'light-cycles'].map((suite) => ({ ...row, suite }));
  const run = {
    run: digest('one'),
    inputs: digest('src'),
    started: 1,
    complete: true,
    cases,
  };
  const changed = cases.map((c) =>
    c.suite === 'pong' ? { ...c, status: 'failed' } : c
  );
  const result = criticalTestMetrics([
    run,
    { ...run, run: digest('two'), started: 2, cases: changed },
  ]);
  expect(result).toMatchObject({
    ambiguous: 0,
    missing: 0,
    failed: 1,
    mixedOutcomes: { matched: 1, total: 2 },
  });
  expect(result.mixed[0]).toMatchObject({ suite: 'pong' });
});
