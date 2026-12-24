import type { FindingKind } from '@platform/exploratory-testing-shared/classify';
import type { TrackedFinding } from './tracked-finding';
import { classificationOf, resolutionOf } from './tracked-finding';

export type Hours = {
  readonly count: number;
  readonly median: number;
  readonly worst: number;
} | null;

export type FindingsEffectiveness = {
  readonly unique: number;
  readonly byClassification: Readonly<Record<FindingKind, number>>;
  readonly byMechanism: Readonly<Record<string, number>>;
  readonly productBugs: {
    readonly confirmed: number;
    readonly verifiedFixed: number;
    readonly open: number;
    readonly closedUnverified: number;
    readonly byMechanism: Readonly<Record<string, number>>;
  };
  readonly remediation: {
    readonly reopened: number;
    readonly returned: number;
    readonly hoursToIssue: Hours;
    readonly hoursToClassification: Hours;
    readonly hoursToMergedFix: Hours;
    readonly hoursFromFixToVerified: Hours;
  };
  readonly shrinking: {
    readonly findings: number;
    readonly steps: number;
    readonly shortenedTo: number;
    readonly outOfTime: number;
  } | null;
  readonly signal: {
    readonly adjudicated: number;
    readonly pending: number;
    readonly productBugPrecision: number | null;
    readonly actionableRate: number | null;
    readonly falsePositiveRate: number | null;
    readonly reproductionRate: number | null;
    readonly replaySuccessRate: number | null;
    readonly duplicateRate: number | null;
    readonly occurrencesPerFinding: number | null;
    readonly verifiedFixRate: number | null;
  };
};

const HOUR_MS = 3_600_000;
const NOT_ACTIONABLE: readonly FindingKind[] = [
  'false-positive',
  'unreproducible',
  'duplicate',
];

function hoursBetween(
  from: string | null | undefined,
  to: string | null | undefined
): readonly number[] {
  if (from === null || from === undefined || to === null || to === undefined)
    return [];
  const hours = (Date.parse(to) - Date.parse(from)) / HOUR_MS;
  return Number.isFinite(hours) && hours >= 0 ? [hours] : [];
}

function medianOf(values: readonly number[]): number | undefined {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
}

function summary(values: readonly number[]): Hours {
  const sorted = values.toSorted((a, b) => a - b);
  const median = medianOf(values);
  const worst = sorted.at(-1);
  return median === undefined || worst === undefined
    ? null
    : { count: sorted.length, median, worst };
}

function share(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

function tally(
  findings: readonly TrackedFinding[],
  keysOf: (finding: TrackedFinding) => readonly string[]
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const finding of findings)
    for (const key of keysOf(finding)) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
}

function classificationCounts(
  findings: readonly TrackedFinding[]
): Readonly<Record<FindingKind, number>> {
  const counts = tally(findings, (finding) => [classificationOf(finding)]);
  return {
    unconfirmed: 0,
    'product-bug': 0,
    'simulator-bug': 0,
    'invalid-invariant': 0,
    'generator-bug': 0,
    'infrastructure-bug': 0,
    'fidelity-discrepancy': 0,
    unreproducible: 0,
    'false-positive': 0,
    duplicate: 0,
    ...counts,
  };
}

function isFixed(finding: TrackedFinding): boolean {
  return (
    finding.issue.state === 'closed' && resolutionOf(finding)?.as === 'fixed'
  );
}

function productBugs(
  findings: readonly TrackedFinding[]
): FindingsEffectiveness['productBugs'] {
  const confirmed = findings.filter(
    (finding) => classificationOf(finding) === 'product-bug'
  );
  const verifiedFixed = confirmed.filter(isFixed).length;
  const open = confirmed.filter(({ issue }) => issue.state === 'open').length;
  return {
    confirmed: confirmed.length,
    verifiedFixed,
    open,
    closedUnverified: confirmed.length - verifiedFixed - open,
    byMechanism: tally(confirmed, ({ record }) => record.mechanisms),
  };
}

function remediation(
  findings: readonly TrackedFinding[]
): FindingsEffectiveness['remediation'] {
  const fixed = findings.filter(isFixed);
  return {
    reopened: findings.filter(({ record }) => record.reopened > 0).length,
    returned: findings.filter(({ record }) => record.returned > 0).length,
    hoursToIssue: summary(
      findings.flatMap(({ issue, record }) =>
        hoursBetween(record.discovery.at, issue.createdAt)
      )
    ),
    hoursToClassification: summary(
      findings.flatMap(({ record }) =>
        hoursBetween(
          record.discovery.at,
          record.history.find(({ finding }) => finding !== 'unconfirmed')?.at
        )
      )
    ),
    hoursToMergedFix: summary(
      fixed.flatMap(({ issue, record }) =>
        hoursBetween(record.discovery.at, issue.closedAt)
      )
    ),
    hoursFromFixToVerified: summary(
      fixed.flatMap(({ issue, record }) =>
        hoursBetween(issue.closedAt, record.resolution?.at)
      )
    ),
  };
}

function shrinking(
  findings: readonly TrackedFinding[]
): FindingsEffectiveness['shrinking'] {
  const shrunk = findings.flatMap(({ record }) => record.shrunk ?? []);
  const steps = medianOf(shrunk.map(({ from }) => from));
  const shortenedTo = medianOf(shrunk.map(({ to }) => to));
  return steps === undefined || shortenedTo === undefined
    ? null
    : {
        findings: shrunk.length,
        steps,
        shortenedTo,
        outOfTime: shrunk.filter(({ exhausted }) => exhausted).length,
      };
}

function replaySuccess(findings: readonly TrackedFinding[]): number | null {
  const first = findings.flatMap(({ record }) => record.attempts.slice(0, 1));
  const sum = (amount: 'attempts' | 'reproduced'): number =>
    first.reduce((total, attempt) => total + attempt[amount], 0);
  return share(sum('reproduced'), sum('attempts'));
}

export type ExploredVolume = {
  readonly since: string;
  readonly scenarios: number;
  readonly runnerHours: number;
};

export type ProductBugYield = {
  readonly found: number;
  readonly perMillionScenarios: number | null;
  readonly perRunnerHour: number | null;
};

export function productBugYield(
  tracked: readonly TrackedFinding[],
  { since, scenarios, runnerHours }: ExploredVolume
): ProductBugYield {
  const found = tracked.filter(
    (finding) =>
      !finding.record.synthetic &&
      classificationOf(finding) === 'product-bug' &&
      Date.parse(finding.record.discovery.at) >= Date.parse(since)
  ).length;
  return {
    found,
    perMillionScenarios: share(found * 1_000_000, scenarios),
    perRunnerHour: share(found, runnerHours),
  };
}

export function measureFindings(
  tracked: readonly TrackedFinding[]
): FindingsEffectiveness {
  const real = tracked.filter(({ record }) => !record.synthetic);
  const unique = real.filter(
    (finding) => classificationOf(finding) !== 'duplicate'
  );
  const byClassification = classificationCounts(real);
  const pending = byClassification.unconfirmed;
  const adjudicated = unique.length - pending;
  const bugs = productBugs(unique);
  const actionable = unique.filter(
    (finding) =>
      classificationOf(finding) !== 'unconfirmed' &&
      !NOT_ACTIONABLE.includes(classificationOf(finding))
  ).length;
  const reproduced = unique.filter(({ record }) =>
    record.attempts.some((attempt) => attempt.reproduced > 0)
  ).length;
  const occurrences = unique.reduce(
    (sum, { record }) => sum + record.occurrences,
    0
  );
  return {
    unique: unique.length,
    byClassification,
    byMechanism: tally(unique, ({ record }) => record.mechanisms),
    productBugs: bugs,
    remediation: remediation(unique),
    shrinking: shrinking(unique),
    signal: {
      adjudicated,
      pending,
      productBugPrecision: share(bugs.confirmed, adjudicated),
      actionableRate: share(actionable, adjudicated),
      falsePositiveRate: share(byClassification['false-positive'], adjudicated),
      reproductionRate: share(reproduced, unique.length),
      replaySuccessRate: replaySuccess(unique),
      duplicateRate: share(real.length - unique.length, real.length),
      occurrencesPerFinding: share(occurrences, unique.length),
      verifiedFixRate: share(bugs.verifiedFixed, bugs.confirmed),
    },
  };
}
