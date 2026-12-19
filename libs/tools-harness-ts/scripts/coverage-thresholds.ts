import type { PackageCoverage } from './report';

type Metric = 'lines' | 'functions' | 'branches';

export type CoverageThreshold = {
  readonly metric: Metric;
  readonly minimum: number;
};

export const THRESHOLD_ENV: ReadonlyMap<Metric, string> = new Map<
  Metric,
  string
>([
  ['lines', 'VERIFY_MIN_LINE_COVERAGE'],
  ['functions', 'VERIFY_MIN_FUNCTION_COVERAGE'],
  ['branches', 'VERIFY_MIN_BRANCH_COVERAGE'],
]);

function parseMinimum(raw: string, source: string): number {
  const value = Number(raw);
  if (
    raw.trim() === '' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100
  ) {
    throw new Error(
      `[coverage] ${source} must be a percentage from 0 to 100, got ${JSON.stringify(raw)}`
    );
  }
  return value;
}

export function coverageThresholds(
  flags: ReadonlyMap<string, string>,
  env: Readonly<Record<string, string | undefined>>
): CoverageThreshold[] {
  const thresholds: CoverageThreshold[] = [];
  for (const [metric, key] of THRESHOLD_ENV) {
    const flag = `--min-${metric}`;
    const cli = flags.get(flag);
    const raw = cli ?? env[key];
    if (raw === undefined) continue;
    thresholds.push({
      metric,
      minimum: parseMinimum(raw, cli === undefined ? key : flag),
    });
  }
  return thresholds;
}

export function coverageFailures(
  totals: PackageCoverage,
  thresholds: readonly CoverageThreshold[]
): string[] {
  const failures: string[] = [];
  for (const { metric, minimum } of thresholds) {
    const found = totals[`${metric}Found`];
    const actual = found === 0 ? 0 : (totals[`${metric}Hit`] * 100) / found;
    if (actual >= minimum) continue;
    const measured = found === 0 ? ' (no coverage data)' : '';
    const name = metric === 'branches' ? 'branch' : metric.slice(0, -1);
    failures.push(
      `[coverage] ${name} coverage is ${String(actual)}%${measured}, below required ${String(minimum)}%`
    );
  }
  return failures;
}

type Baseline = readonly [
  linesHit: number,
  linesFound: number,
  functionsHit: number,
  functionsFound: number,
  filesReached: number,
  filesTotal: number,
];

const baselines = new Map<string, Baseline>([
  ['@libs/connect-four-shared-ts', [1397, 1512, 138, 148, 14, 17]],
  ['@libs/game-simulation-shared-ts', [481, 606, 66, 87, 9, 19]],
  ['@libs/permissions-shared-ts', [1570, 1878, 113, 145, 24, 38]],
  ['@pkgs/db-schema-root-shared-ts', [2139, 2728, 205, 265, 20, 25]],
  ['@pkgs/glicko2-shared-ts', [124, 125, 11, 11, 1, 1]],
  ['@pkgs/permissions-shared-ts', [884, 915, 104, 105, 13, 13]],
  ['@pkgs/room-root-shared-ts', [292, 338, 32, 39, 4, 25]],
  ['@pkgs/turn-game-shared-ts', [344, 458, 52, 61, 4, 12]],
]);

export function criticalPackage(name: string): boolean {
  return baselines.has(name);
}

function ratioFailure(
  hit: number,
  found: number,
  base: readonly [number, number]
): boolean {
  return (
    !Number.isSafeInteger(hit) ||
    !Number.isSafeInteger(found) ||
    found <= 0 ||
    hit > found ||
    hit * base[1] < base[0] * found
  );
}

export function criticalCoverageFailures(
  packages: readonly PackageCoverage[]
): string[] {
  const errors: string[] = [];
  for (const [name, [lh, lf, fh, ff, reached, total]] of baselines) {
    const matches = packages.filter((item) => item.name === name);
    const result = matches[0];
    if (!result || matches.length !== 1) {
      errors.push(`${name}: expected one coverage result`);
      continue;
    }
    const metrics = [
      ['lines', result.linesHit, result.linesFound, lh, lf],
      ['functions', result.functionsHit, result.functionsFound, fh, ff],
      ['files', result.filesReached, result.filesTotal, reached, total],
    ] as const;
    for (const [metric, hit, found, minimum, denominator] of metrics) {
      if (ratioFailure(hit, found, [minimum, denominator]))
        errors.push(
          `${name}: invalid or regressed ${metric} ${hit}/${found}, floor ${minimum}/${denominator}`
        );
    }
  }
  return errors;
}
