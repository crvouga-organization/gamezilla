import type { ComparisonVerdict } from '@platform/exploratory-testing-shared/compare-fidelities';
import { faultCoverage } from '@platform/exploratory-testing-shared/strategies';
import { measureFindings } from '@product/exploratory-findings-server/effectiveness';
import type { TrackedFinding } from '@product/exploratory-findings-server/tracked-finding';
import {
  classificationOf,
  resolutionOf,
} from '@product/exploratory-findings-server/tracked-finding';
import type { KnownTarget } from '@product/exploratory-testing-harness/catalog-targets';
import type { ExplorationState } from '@product/exploratory-testing-harness/exploration-state';
import { COMPARED_AT } from '@product/exploratory-testing-harness/fidelity-comparisons';
import type { Generation } from '@product/exploratory-testing-harness/generation';
import type { WorkflowRun } from './workflow-runs';
import { isActive } from './workflow-runs';

export type HealthFacts = {
  readonly now: number;
  readonly state: ExplorationState | null;
  readonly targets: readonly KnownTarget[];
  readonly exploration: readonly WorkflowRun[];
  readonly regression: readonly WorkflowRun[];
  readonly contracts: readonly WorkflowRun[];
  readonly healthRuns: number;
  readonly switchedOff: readonly string[];
  readonly findings: readonly TrackedFinding[];
};

export type Signal = {
  readonly name: string;
  readonly healthy: boolean;
  readonly detail: string;
};

const HOUR_MS = 3_600_000;
const LIMITS = {
  settlingHealthRuns: 6,
  settlingHours: 24,
  hoursWithoutSuccess: 5,
  hoursWithoutRegressionTesting: 6,
  hoursWithoutBrowserContracts: 48,
  failedOfLastRuns: 2,
  lastRuns: 6,
  lostLaneShare: 0.2,
  throughputShare: 0.3,
  comparableGenerations: 5,
  coverageHours: 24,
  comparisonHours: 48,
  inconclusiveShare: 0.8,
  unfiledRuns: 12,
  unfiledRecentGenerations: 2,
  unconfirmedHours: 72,
  unverifiedHours: 24,
  unfixedHours: 7 * 24,
  adjudicated: 5,
  noiseShare: 0.3,
} as const;
const FAILED = ['failure', 'timed_out', 'startup_failure'];

function hoursSince(at: string, now: number): number {
  return (now - Date.parse(at)) / HOUR_MS;
}

function hours(value: number): string {
  return `${value.toFixed(1)} h`;
}

function justStarted({ healthRuns }: HealthFacts): boolean {
  return healthRuns < LIMITS.settlingHealthRuns;
}

function lastSuccess(
  runs: readonly WorkflowRun[],
  {
    name,
    limit,
    facts,
  }: {
    readonly name: string;
    readonly limit: number;
    readonly facts: HealthFacts;
  }
): Signal {
  const { now } = facts;
  const last = runs.find(({ conclusion }) => conclusion === 'success');
  if (last === undefined)
    return {
      name,
      healthy: justStarted(facts) || (runs.length > 0 && runs.every(isActive)),
      detail:
        runs.length === 0
          ? 'no run yet'
          : `none of the last ${String(runs.length)} runs succeeded`,
    };
  const age = hoursSince(last.updated_at, now);
  return {
    name,
    healthy: age <= limit,
    detail: `the last success was ${hours(age)} ago, at most ${hours(limit)} is healthy`,
  };
}

function repeatedFailures(runs: readonly WorkflowRun[]): Signal {
  const ended = runs
    .filter(
      (run) =>
        !isActive(run) &&
        run.conclusion !== 'cancelled' &&
        run.conclusion !== 'skipped'
    )
    .slice(0, LIMITS.lastRuns);
  const failed = ended.filter(({ conclusion }) =>
    FAILED.includes(conclusion ?? '')
  ).length;
  return {
    name: 'Exploration runs succeed',
    healthy: failed <= LIMITS.failedOfLastRuns,
    detail:
      ended.length === 0
        ? 'no run ended yet'
        : `${String(failed)} of the last ${String(ended.length)} runs failed`,
  };
}

function lanesSurvive(recent: readonly Generation[]): Signal {
  const ends = recent.slice(-LIMITS.comparableGenerations);
  const count = (names: readonly string[] | null): number =>
    ends
      .flatMap(({ lanes }) => Object.entries(lanes))
      .filter(([end]) => names === null || names.includes(end))
      .reduce((sum, [, amount]) => sum + amount, 0);
  const all = count(null);
  const lost = count(['crashed', 'hung', 'interrupted']);
  const runners = ends.reduce((sum, { lostRunners }) => sum + lostRunners, 0);
  return {
    name: 'Lanes and runners survive',
    healthy: runners <= 1 && (all === 0 || lost / all <= LIMITS.lostLaneShare),
    detail: `${String(lost)} of ${String(all)} lanes crashed, hung or were interrupted, ${String(runners)} runners sent no report`,
  };
}

function rate({ volume }: Generation): number {
  return volume.laneMs <= 0 ? 0 : (volume.commands * HOUR_MS) / volume.laneMs;
}

function throughput(recent: readonly Generation[]): Signal {
  const name = 'Exploration keeps its speed';
  const latest = recent.at(-1);
  const comparable = recent
    .slice(0, -1)
    .filter(({ profile }) => profile === latest?.profile)
    .map(rate)
    .toSorted((a, b) => a - b);
  const usual = comparable[Math.floor(comparable.length / 2)];
  if (
    latest === undefined ||
    usual === undefined ||
    comparable.length < LIMITS.comparableGenerations
  )
    return { name, healthy: true, detail: 'too few generations to compare' };
  const now = rate(latest);
  return {
    name,
    healthy: now >= usual * LIMITS.throughputShare,
    detail: `${String(Math.round(now))} commands per lane-hour, usually ${String(Math.round(usual))}`,
  };
}

function listed(names: readonly string[]): string {
  const shown = names.slice(0, 8).join(', ');
  return names.length > 8
    ? `${shown} and ${String(names.length - 8)} more`
    : shown;
}

function faultGaps(
  targets: readonly KnownTarget[],
  lately: (target: string, feature: string) => boolean
): readonly string[] {
  return targets.flatMap((target) => {
    const {
      missing,
      withoutWork,
      unmonitored,
      unreached,
      notFired,
      unswept,
      unsweptPhases,
      uncheckedRecovery,
    } = faultCoverage(target, (feature) => lately(target.id, feature));
    return [
      ...missing.map((name) => `${target.id} ${name} (unused)`),
      ...unmonitored.map((name) => `${target.id} ${name} (no monitor)`),
      ...unreached.map((name) => `${target.id} ${name} (no site reached)`),
      ...notFired.map((name) => `${target.id} ${name} (never fired)`),
      ...[...unswept, ...unsweptPhases].map(
        (name) => `${target.id} ${name} (no confirmed sweep)`
      ),
      ...uncheckedRecovery.map(
        (name) => `${target.id} ${name} (no checked recovery)`
      ),
      ...withoutWork.map(
        (name) => `${target.id} ${name} (no following command)`
      ),
    ];
  });
}

function coverage(
  { targets, now }: HealthFacts,
  state: ExplorationState,
  recent: readonly Generation[]
): readonly Signal[] {
  const oldest = recent
    .filter(({ endedAt }) => hoursSince(endedAt, now) <= LIMITS.coverageHours)
    .at(0)?.generation;
  const lately = (target: string, feature: string | null): boolean => {
    const book = state.coverage[target];
    if (oldest === undefined || book === undefined) return false;
    return feature === null
      ? Object.values(book).some(([, generation]) => generation >= oldest)
      : (book[feature]?.[1] ?? 0) >= oldest;
  };
  const idle = targets.flatMap(({ id }) => (lately(id, null) ? [] : [id]));
  const unchecked = targets.flatMap(({ id, invariants }) =>
    invariants.flatMap((invariant) =>
      lately(id, `inv:${invariant}`) ? [] : [`${id} ${invariant}`]
    )
  );
  const gaps = faultGaps(targets, lately);
  const audits = recent.reduce(
    (sum, { volume }) => sum + volume.determinismAudits,
    0
  );
  return [
    {
      name: 'Every target is explored daily',
      healthy: idle.length === 0,
      detail:
        idle.length === 0
          ? `${String(targets.length)} targets`
          : `not explored: ${listed(idle)}`,
    },
    {
      name: 'Every invariant is checked daily',
      healthy: unchecked.length === 0,
      detail:
        unchecked.length === 0
          ? 'all of them'
          : `never evaluated: ${listed(unchecked)}`,
    },
    {
      name: 'Every fault fires and is followed by a command daily',
      healthy: gaps.length === 0,
      detail: gaps.length === 0 ? 'all of them' : listed(gaps),
    },
    {
      name: 'Replays are checked for determinism',
      healthy: audits > 0,
      detail: `${String(audits)} replays compared with their recording`,
    },
  ];
}

const CONCLUSIVE: readonly ComparisonVerdict[] = [
  'agrees',
  'reproduced',
  'differs',
];

function comparisons(
  { targets, now }: HealthFacts,
  recent: readonly Generation[]
): readonly Signal[] {
  if (!targets.some(({ fidelities }) => fidelities.includes(COMPARED_AT)))
    return [];
  const lately = recent.filter(
    ({ endedAt }) => hoursSince(endedAt, now) <= LIMITS.comparisonHours
  );
  const count = (verdicts: readonly ComparisonVerdict[]): number =>
    lately
      .flatMap((one) => verdicts.map((verdict) => one.comparisons[verdict]))
      .reduce((sum: number, amount) => sum + (amount ?? 0), 0);
  const conclusive = count(CONCLUSIVE);
  const played = conclusive + count(['inconclusive']);
  return [
    {
      name: 'The simulation is compared with a real stack',
      healthy:
        conclusive > 0 &&
        played - conclusive <= played * LIMITS.inconclusiveShare,
      detail: `${String(conclusive)} of ${String(played)} comparisons in ${String(LIMITS.comparisonHours)} h gave an answer`,
    },
  ];
}

function overdue(
  name: string,
  findings: readonly TrackedFinding[],
  since: (finding: TrackedFinding) => string | null,
  { now, limit }: { readonly now: number; readonly limit: number }
): Signal {
  const late = findings.filter((finding) => {
    const at = since(finding);
    return at !== null && hoursSince(at, now) > limit;
  });
  return {
    name,
    healthy: late.length === 0,
    detail:
      late.length === 0
        ? `none is older than ${String(limit)} h`
        : late.map(({ issue }) => `#${String(issue.number)}`).join(', '),
  };
}

function remediation({ findings, now }: HealthFacts): readonly Signal[] {
  const real = findings.filter(({ record }) => !record.synthetic);
  const open = real.filter(({ issue }) => issue.state === 'open');
  return [
    overdue(
      'Findings get a classification',
      open.filter((finding) => classificationOf(finding) === 'unconfirmed'),
      ({ issue }) => issue.createdAt,
      { now, limit: LIMITS.unconfirmedHours }
    ),
    overdue(
      'Confirmed product bugs get fixed',
      open.filter((finding) => classificationOf(finding) === 'product-bug'),
      ({ issue }) => issue.createdAt,
      { now, limit: LIMITS.unfixedHours }
    ),
    overdue(
      'Closed findings are checked on main',
      real.filter(
        (finding) =>
          finding.issue.state === 'closed' && resolutionOf(finding) === null
      ),
      ({ issue }) => issue.closedAt,
      { now, limit: LIMITS.unverifiedHours }
    ),
  ];
}

function filing(
  { findings }: HealthFacts,
  state: ExplorationState,
  recent: readonly Generation[]
): Signal {
  const tracked = new Set(
    findings.flatMap(({ record }) => record.fingerprints)
  );
  const cutoff = recent.at(-LIMITS.unfiledRecentGenerations)?.endedAt;
  const stillSeen = (lastSeen: string): boolean =>
    cutoff === undefined || Date.parse(lastSeen) >= Date.parse(cutoff);
  const unfiled = Object.entries(state.sightings).flatMap(
    ([fingerprint, { runs, lastSeen }]) =>
      runs >= LIMITS.unfiledRuns &&
      stillSeen(lastSeen) &&
      !tracked.has(fingerprint)
        ? [fingerprint]
        : []
  );
  return {
    name: 'Findings become issues',
    healthy: unfiled.length === 0,
    detail:
      unfiled.length === 0
        ? `${String(tracked.size)} fingerprints are tracked`
        : `seen in ${String(LIMITS.unfiledRuns)} runs or more without an issue: ${listed(unfiled)}`,
  };
}

function noise({ findings }: HealthFacts): Signal {
  const { byClassification, signal } = measureFindings(findings);
  const useless =
    byClassification['false-positive'] +
    byClassification.unreproducible +
    byClassification.duplicate;
  const judged = signal.adjudicated + byClassification.duplicate;
  return {
    name: 'Findings are worth reading',
    healthy:
      judged < LIMITS.adjudicated || useless <= judged * LIMITS.noiseShare,
    detail: `${String(useless)} of ${String(judged)} judged findings were false, unreproducible or duplicate`,
  };
}

export function healthSignals(facts: HealthFacts): readonly Signal[] {
  const { now, state, exploration, regression, contracts, switchedOff } = facts;
  const recent = state?.history.recent ?? [];
  const always = [
    {
      name: 'The workflows are switched on',
      healthy: switchedOff.length === 0,
      detail:
        switchedOff.length === 0
          ? 'all of them'
          : `switched off: ${listed(switchedOff)}`,
    },
    lastSuccess(exploration, {
      name: 'Exploration runs',
      limit: LIMITS.hoursWithoutSuccess,
      facts,
    }),
    repeatedFailures(exploration),
    lastSuccess(regression, {
      name: 'Regression testing runs',
      limit: LIMITS.hoursWithoutRegressionTesting,
      facts,
    }),
    lastSuccess(contracts, {
      name: 'Real browsers are compared with the simulated one',
      limit: LIMITS.hoursWithoutBrowserContracts,
      facts,
    }),
    ...remediation(facts),
    noise(facts),
  ];
  if (state === null)
    return [
      ...always,
      {
        name: 'Exploration remembers what it learned',
        healthy: justStarted(facts),
        detail: 'no saved state was found',
      },
    ];
  const age = hoursSince(state.history.since, now);
  const measured = [
    lanesSurvive(recent),
    throughput(recent),
    filing(facts, state, recent),
  ];
  return [
    ...always,
    ...measured,
    ...(age < LIMITS.settlingHours ? [] : coverage(facts, state, recent)),
    ...(age < LIMITS.settlingHours ? [] : comparisons(facts, recent)),
  ];
}

export function shouldRestart(
  exploration: readonly WorkflowRun[],
  now: number
): boolean {
  const newest = exploration[0];
  return (
    !exploration.some(isActive) &&
    (newest === undefined || hoursSince(newest.created_at, now) > 3)
  );
}
