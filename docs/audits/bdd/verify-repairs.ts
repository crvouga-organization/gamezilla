// @io-wall-ok filesystem
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  productSpecFile,
  specTreeFiles,
} from '../../../platform/spec-languages/conformance-server/src/spec-locations';
import { isSpecPath } from '../../../platform/spec-languages/conformance-shared/src/spec-paths';
import { readWorkspaces } from '../../../platform/system/fs-server/src/workspaces';
import {
  cell,
  check,
  HERE,
  isRecord,
  ROOT,
  type Row,
  repairRows,
  repairSnapshot,
  sameSet,
  sha256,
  unique,
  writeLine,
} from './verify-io';

const ADDITIONAL_SCRIPTS = new Set([
  'test:posix',
  'test:integration',
  'storybook:mcp:test',
]);

function suiteForScript(task: string): string | null {
  if (/^test:spec:[0-9]+$/.test(task)) return 'spec';
  if (
    task === 'test' ||
    task.startsWith('test:unit:') ||
    task.startsWith('test:contract')
  )
    return 'unit';
  return ADDITIONAL_SCRIPTS.has(task) ? 'additional' : null;
}

function readPackageScripts(manifest: Buffer): readonly string[] {
  const parsed: unknown = JSON.parse(manifest.toString('utf8'));
  if (!isRecord(parsed) || !isRecord(parsed['scripts'])) return [];
  return Object.keys(parsed['scripts']);
}

function collectPackageJobs(
  pkg: string,
  manifest: Buffer,
  expected: Set<string>
): void {
  for (const task of readPackageScripts(manifest)) {
    const suite = suiteForScript(task);
    if (suite !== null) expected.add(JSON.stringify([suite, pkg, task]));
  }
}

type Snapshot = ReturnType<typeof repairSnapshot>;

function workingSnapshot(): Snapshot {
  return {
    specs: new Map(
      specTreeFiles(ROOT).map((path) => [path, readFileSync(join(ROOT, path))])
    ),
    manifests: new Map(
      readWorkspaces(ROOT).map(({ path }) => [
        path,
        readFileSync(join(ROOT, path, 'package.json')),
      ])
    ),
  };
}

function expectedTestJobs(snapshot: Snapshot): Set<string> {
  const expected = new Set<string>();
  for (const [owner, manifest] of snapshot.manifests) {
    collectPackageJobs(owner, manifest, expected);
  }
  return expected;
}

function specSource(snapshot: Snapshot, path: string): Buffer {
  const source = snapshot.specs.get(path);
  check(source, `missing specification ${path}`);
  return source;
}

function checkTestJobRow(key: string, row: Row): number {
  const passed = Number(row['passed']);
  const failed = Number(row['failed']);
  const skipped = Number(row['skipped']);
  const todo = Number(row['todo']);
  check(Math.min(passed, failed, skipped, todo) >= 0 && todo === 0, key);
  const status = row['job_verdict'] ?? '';
  const total = passed + failed + skipped;
  if (status === 'UNVERIFIED') {
    check(total === 0 && Boolean(row['note']), key);
  } else {
    check(status === (failed > 0 ? 'FAIL' : 'PASS') && total > 0, key);
  }
  check(skipped === 0 || Boolean(row['note']), `${key}: undocumented skip`);
  return passed;
}

function verifyTestRun(ledger: string, snapshot: Snapshot): void {
  const jobs = repairRows('test-run', 'suite', 'package', 'script');
  check(
    sameSet(new Set(jobs.keys()), expectedTestJobs(snapshot)),
    'runner inventory changed'
  );
  const totals: Record<string, number> = {};
  for (const [k, row] of jobs) {
    const suite = row['suite'] ?? '';
    totals[suite] = (totals[suite] ?? 0) + checkTestJobRow(k, row);
  }
  for (const [suite, count] of Object.entries(totals)) {
    check(
      ledger.includes(`${count.toLocaleString('en-US')} ${suite} tests`),
      `outdated test totals: ${suite}`
    );
  }
  writeLine('Reconciled', jobs.size, 'package jobs', totals);
}

const RELEASE_PARTITIONS = new Set(['0', '1', '2']);

function checkReleaseRow(
  snapshot: Snapshot,
  key: string,
  row: Row
): {
  readonly part: string;
  readonly passed: boolean;
} {
  const path = cell(row, 'feature');
  check(
    snapshot.specs.has(path) && isSpecPath(path) && path.endsWith('.feature'),
    path
  );
  const part = cell(row, 'partition');
  check(Boolean(cell(row, 'example')) && RELEASE_PARTITIONS.has(part), key);
  const failure = cell(row, 'failure');
  const verdict = cell(row, 'scenario_verdict');
  check(
    Boolean(failure) && verdict === (failure === '-' ? 'PASS' : 'FAIL'),
    key
  );
  return { part, passed: verdict === 'PASS' };
}

function verifyReleaseRun(snapshot: Snapshot): void {
  const samples = repairRows('release-run', 'feature', 'example');
  const partitions: Record<string, number> = {};
  let passed = 0;
  for (const [k, row] of samples) {
    const result = checkReleaseRow(snapshot, k, row);
    partitions[result.part] = (partitions[result.part] ?? 0) + 1;
    if (result.passed) passed += 1;
  }
  const counts = Object.values(partitions).sort((a, b) => a - b);
  check(
    JSON.stringify(counts) === JSON.stringify([15, 18, 18]),
    'release selection changed'
  );
  const runDoc = readFileSync(join(HERE, 'RUN.md'), 'utf8');
  check(
    runDoc.includes(
      `${String(passed)} of ${String(samples.size)} scenarios passing`
    ),
    'release totals'
  );
  writeLine('Reconciled', samples.size, 'release examples,', passed, 'passing');
}

function collectServerGaps(
  decisions: ReadonlyMap<string, Row>,
  gaps: ReadonlyMap<string, Row>
): Map<string, number> {
  const missing = new Map<string, number>();
  for (const [k, gap] of gaps) {
    const pk = JSON.stringify([gap['path'] ?? '', gap['obligation'] ?? '']);
    const source = decisions.get(pk);
    check(source !== undefined, k);
    check(
      (gap['obligation'] ?? '').includes('server') && gap['verdict'] === 'FAIL',
      k
    );
    check(
      Boolean(gap['input']) &&
        Boolean(gap['owner_review']) &&
        gap['outputs_required'] === source['expected_outputs'],
      k
    );
    missing.set(pk, (missing.get(pk) ?? 0) + 1);
  }
  return missing;
}

function verifyDecisionRepairs(snapshot: Snapshot): {
  readonly decisions: number;
  readonly gaps: number;
  readonly expected: number;
  readonly observed: number;
} {
  const decisions = repairRows('comparison-results', 'path', 'obligation');
  const gaps = repairRows('server-gaps', 'path', 'obligation', 'input');
  const dmnFiles = [...snapshot.specs.keys()].filter((path) =>
    path.endsWith('.dmn')
  );
  const hashes = new Map(
    dmnFiles.map((path) => [path, sha256(specSource(snapshot, path))])
  );
  const paths = new Set([...decisions.values()].map((r) => r['path'] ?? ''));
  check(sameSet(new Set(hashes.keys()), paths), 'decision file coverage');
  const missing = collectServerGaps(decisions, gaps);
  let expected = 0;
  let observed = 0;
  for (const [k, row] of decisions) {
    const path = row['path'] ?? '';
    check(hashes.get(path) === row['spec_sha256'], `${path}: source changed`);
    const need = Number(row['expected_case_count']);
    const seen = Number(row['matched_case_count']);
    const absent = missing.get(k) ?? 0;
    check(seen >= 0 && seen <= need && need - seen === absent, k);
    check(row['comparison_verdict'] === (absent > 0 ? 'FAIL' : 'PASS'), k);
    check(Boolean(row['problem']) === absent > 0, `${k}: diagnostic`);
    expected += need;
    observed += seen;
  }
  return { decisions: decisions.size, gaps: gaps.size, expected, observed };
}

function checkRouteRow(
  snapshot: Snapshot,
  name: string,
  row: Row,
  model: string
): boolean {
  check(
    cell(row, 'model_sha256') === model && cell(row, 'chart_replay') === 'PASS',
    name
  );
  const events = Number(row['events']);
  check(
    Number(row['terminal_checks']) > 0 &&
      Number(row['target_checks']) >= events &&
      events >= 0,
    name
  );
  const path = cell(row, 'exercised_by');
  if (!path) {
    check(
      cell(row, 'product_run') === 'UNVERIFIED' &&
        !cell(row, 'feature_sha256') &&
        !cell(row, 'observed_scenario'),
      name
    );
    return false;
  }
  const source = specSource(snapshot, path);
  check(sha256(source) === cell(row, 'feature_sha256'), path);
  const scenario = cell(row, 'observed_scenario').replace(/^scenario:/, '');
  check(
    Boolean(scenario) &&
      source.toString('utf8').includes(scenario) &&
      cell(row, 'product_run') === 'PASS',
    name
  );
  return true;
}

function verifyRouteRepairs(snapshot: Snapshot): {
  readonly total: number;
  readonly verified: number;
} {
  const routes = repairRows('route-results', 'route');
  const model = createHash('sha256')
    .update(specSource(snapshot, productSpecFile(ROOT, 'product.machine.json')))
    .update(Uint8Array.from([0]))
    .update(specSource(snapshot, productSpecFile(ROOT, 'journeys.yaml')))
    .digest('hex');
  check(
    sameSet(
      new Set(routes.keys()),
      new Set(unique('model-journeys', 'title').keys())
    ),
    'journey coverage'
  );
  let verified = 0;
  for (const [name, row] of routes) {
    if (checkRouteRow(snapshot, name, row, model)) verified += 1;
  }
  return { total: routes.size, verified };
}

export function verifyRepairs(workingTree: boolean): void {
  const snapshot = workingTree ? workingSnapshot() : repairSnapshot();
  writeLine(
    'Checking repairs against',
    workingTree ? 'the working tree' : 'the archived repair revision'
  );
  const decisionStats = verifyDecisionRepairs(snapshot);
  const routeStats = verifyRouteRepairs(snapshot);
  const ledger = readFileSync(join(HERE, 'REPAIRS.md'), 'utf8');
  verifyTestRun(ledger, snapshot);
  verifyReleaseRun(snapshot);
  const observedText = decisionStats.observed.toLocaleString('en-US');
  const expectedText = decisionStats.expected.toLocaleString('en-US');
  check(
    ledger.includes(`${observedText} of ${expectedText} required comparisons`),
    'decision totals'
  );
  check(
    ledger.includes(
      `reports ${String(routeStats.verified)} of ${String(routeStats.total)}`
    ),
    'journey totals'
  );
  writeLine(
    'Reconciled',
    decisionStats.decisions,
    'obligations,',
    decisionStats.gaps,
    'missing comparisons,',
    routeStats.total,
    'model journeys and',
    routeStats.verified,
    'observed routes'
  );
}
