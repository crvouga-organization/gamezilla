import { count, list, record, text } from './factory-samples';

type Row = ReturnType<typeof record>;

function ratio(hit: unknown, total: unknown) {
  const numerator = count(hit);
  const denominator = count(total);
  if (numerator > denominator) throw new Error('Overstated results');
  return { numerator, denominator };
}

function pair(value: unknown) {
  const values = list(value);
  if (values.length !== 2) throw new Error('Expected a measurement pair');
  return ratio(values[0], values[1]);
}

function retained(
  metric: string,
  current: ReturnType<typeof ratio>,
  previous: ReturnType<typeof ratio>
) {
  if (
    current.denominator === 0 &&
    (metric !== 'branches' || previous.denominator !== 0)
  )
    throw new Error('Missing ' + metric + ' denominator');
  const floor = previous.denominator === 0 ? ratio(1, 1) : previous;
  if (
    BigInt(current.numerator) * BigInt(floor.denominator) <
    BigInt(floor.numerator) * BigInt(current.denominator)
  )
    throw new Error('Regressed ' + metric);
}

function measured(pkg: Row) {
  return {
    lines: ratio(pkg['linesHit'], pkg['linesFound']),
    functions: ratio(pkg['functionsHit'], pkg['functionsFound']),
    files: ratio(pkg['filesReached'], pkg['filesTotal']),
  };
}

function verifySum(total: Row, rows: readonly Row[]) {
  for (const key of [
    'linesHit',
    'linesFound',
    'functionsHit',
    'functionsFound',
    'filesReached',
    'filesTotal',
    'branchesHit',
    'branchesFound',
  ]) {
    const sum = rows.reduce((n, row) => n + count(row[key]), 0);
    if (count(total[key]) !== sum)
      throw new Error('Inconsistent coverage totals for ' + key);
  }
}

function verifyReport(report: Row, packages: ReadonlyMap<string, Row>) {
  const meta = record(report['meta']);
  if (
    list(report['violations']).length ||
    list(meta['failed']).length ||
    list(meta['skipped'])
      .map(text)
      .some((name) => packages.has(name)) ||
    meta['ranPackages'] !== packages.size
  )
    throw new Error('Missing or failed critical packages');
  const rows = [...packages.values()];
  verifySum(record(report['totals']), rows);
  const tiers = new Set<string>();
  for (const tier of list(report['tiers']).map(record)) {
    const name = text(tier['tier']);
    if (tiers.has(name) || tier['name'] !== name)
      throw new Error('Inconsistent coverage tier');
    tiers.add(name);
    verifySum(
      tier,
      rows.filter((row) => row['tier'] === name)
    );
  }
  if (rows.some((row) => !tiers.has(text(row['tier']))))
    throw new Error('Missing coverage tier');
}

function verifyBranches(pkg: Row, execution: Row) {
  const branches = pair(execution['branches']);
  if (
    pkg['branchesHit'] !== branches.numerator ||
    pkg['branchesFound'] !== branches.denominator
  )
    throw new Error('Inconsistent branch results');
}

function indexed(report: Row) {
  const packages = new Map<string, Row>();
  for (const item of list(report['packages']).map(record)) {
    const name = text(item['name']);
    if (packages.has(name)) throw new Error('Repeated critical package');
    packages.set(name, item);
  }
  const execution = record(report['execution']);
  if (packages.size === 0 || Object.keys(execution).length !== packages.size)
    throw new Error('Incomplete execution evidence');
  for (const [name, pkg] of packages)
    verifyBranches(pkg, record(execution[name]));
  verifyReport(report, packages);
  return { packages, execution };
}

function verifyPackage(
  name: string,
  baseline: ReturnType<typeof indexed>,
  candidate: ReturnType<typeof indexed>,
  inventory: Row
) {
  const pkg = record(candidate.packages.get(name));
  const actual = measured(pkg);
  const floor = measured(record(baseline.packages.get(name)));
  for (const key of ['lines', 'functions', 'files'] as const)
    retained(key, actual[key], floor[key]);
  const current = record(candidate.execution[name]);
  const previous = record(baseline.execution[name]);
  for (const key of ['statements', 'branches'])
    retained(key, pair(current[key]), pair(previous[key]));
  verifyCounts(current, pkg, record(inventory[name]));
}

function verifyCounts(current: Row, pkg: Row, expected: Row) {
  if (
    expected['files'] !== pkg['filesTotal'] ||
    expected['branches'] !== pkg['branchesFound'] ||
    expected['statements'] !== pair(current['statements']).denominator
  )
    throw new Error('Incorrect source inventory');
  verifyChanges(current, expected['changed']);
}
function verifyChanges(current: Row, expected: unknown) {
  const changed = pair(current['changed']);
  const total = pair(current['statements']);
  const misses = list(current['misses']).map(text);
  if (
    changed.denominator !== expected ||
    changed.denominator > total.denominator ||
    changed.numerator > total.numerator ||
    changed.denominator - changed.numerator !== misses.length ||
    misses.length > total.denominator - total.numerator ||
    BigInt(changed.numerator) * 100n < BigInt(changed.denominator) * 95n
  )
    throw new Error('Incomplete changed statement coverage');
}

function campaigns(report: Row) {
  const mutants = record(report['mutants']);
  const groups = record(mutants['campaigns']);
  let total = 0;
  for (const [name, value] of Object.entries(groups)) {
    text(name);
    if (!count(value)) throw new Error('Empty mutation campaign');
    total += count(value);
  }
  const cases = record(report['mutationTests']);
  const tests = count(cases['total']);
  if (
    !total ||
    mutants['total'] !== total ||
    mutants['killed'] !== total ||
    tests < Object.keys(groups).length ||
    cases['passed'] !== tests
  )
    throw new Error('Incomplete mutation evidence');
  return { groups, tests, total };
}

function verifyCampaigns(previous: Row, current: Row) {
  const baseline = campaigns(previous);
  const actual = campaigns(current);
  for (const [name, size] of Object.entries(baseline.groups)) {
    if (count(actual.groups[name]) < count(size))
      throw new Error('Regressed mutation campaign');
  }
  if (actual.tests < baseline.tests) throw new Error('Missing mandatory tests');
  return actual.total;
}

function verifySnapshot(
  current: Row,
  expected: { digest: string; revision: string; range: string }
) {
  const snapshot = record(current['snapshot']);
  if (
    !/^[a-f0-9]{64}$/.test(expected.digest) ||
    snapshot['head'] !== expected.revision ||
    snapshot['range'] !== expected.range ||
    snapshot['digest'] !== expected.digest
  )
    throw new Error('Unrelated coverage artifact');
}
export function verifyCriticalEvidence(
  reference: unknown,
  report: unknown,
  expected: {
    revision: string;
    range: string;
    digest: string;
    inventory: Row;
  }
) {
  const current = record(report);
  verifySnapshot(current, expected);
  const previous = record(reference);
  const baseline = indexed(previous);
  const candidate = indexed(current);
  if (
    baseline.packages.size !== candidate.packages.size ||
    Object.keys(expected.inventory).length !== candidate.packages.size
  )
    throw new Error('Missing or failed critical packages');
  for (const name of baseline.packages.keys())
    verifyPackage(name, baseline, candidate, expected.inventory);
  return {
    packages: candidate.packages.size,
    mutants: verifyCampaigns(previous, current),
  };
}
