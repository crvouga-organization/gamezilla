import { faultCoverage } from '@platform/exploratory-testing-shared/strategies';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import type {
  FindingsEffectiveness,
  Hours,
  ProductBugYield,
} from '@product/exploratory-findings-server/effectiveness';
import {
  measureFindings,
  productBugYield,
} from '@product/exploratory-findings-server/effectiveness';
import {
  LABELS,
  labelFor,
} from '@product/exploratory-findings-server/finding-labels';
import type { TrackedFinding } from '@product/exploratory-findings-server/tracked-finding';
import type { KnownTarget } from '@product/exploratory-testing-harness/catalog-targets';
import type { ExplorationEfficiency } from '@product/exploratory-testing-harness/exploration-history';
import {
  explorationEfficiency,
  exploredVolume,
} from '@product/exploratory-testing-harness/exploration-history';
import type { ExplorationState } from '@product/exploratory-testing-harness/exploration-state';
import { comparisonLine } from '@product/exploratory-testing-harness/fidelity-comparisons';
import type { Period } from '@product/exploratory-testing-harness/generation';
import { coverageCounts } from '@product/exploratory-testing-harness/generation';
import {
  count,
  perSecond,
  reachedLine,
  table,
} from '@product/exploratory-testing-harness/generation-summary';

const DAYS_SHOWN = 7;
const HOUR_MS = 3_600_000;

export type EffectivenessFacts = {
  readonly now: number;
  readonly findings: readonly TrackedFinding[];
  readonly state: ExplorationState | null;
  readonly targets: readonly KnownTarget[];
  readonly regressions: readonly RegressionCase[];
};

type Reached = {
  readonly faultPairs: number;
  readonly unmonitored: readonly string[];
  readonly unreached: readonly string[];
  readonly unswept: readonly string[];
  readonly phases: readonly string[];
  readonly unsweptPhases: readonly string[];
  readonly uncheckedRecovery: readonly string[];
  readonly notFired: readonly string[];
  readonly fired: readonly string[];
  readonly unusedFaults: readonly string[];
  readonly faultsWithoutWork: readonly string[];
  readonly behaviours: Readonly<Record<string, number>>;
  readonly targets: number;
  readonly invariants: number;
};

export type Effectiveness = {
  readonly schema: 'exploratory-effectiveness';
  readonly version: 1;
  readonly at: string;
  readonly findings: FindingsEffectiveness;
  readonly regressionCases: {
    readonly all: number;
    readonly fromFindings: number;
  };
  readonly known: {
    readonly faults: number;
    readonly targets: number;
    readonly invariants: number;
  };
  readonly explored: {
    readonly since: string;
    readonly yield: ProductBugYield;
    readonly efficiency: ExplorationEfficiency | null;
    readonly reached: Reached;
    readonly comparisons: Readonly<Record<string, number>>;
    readonly months: readonly Period[];
    readonly days: readonly Period[];
  } | null;
};

function sharesOf(
  { coverage }: ExplorationState,
  targets: readonly KnownTarget[]
): Reached {
  const features = Object.values(coverage).flatMap((book) => Object.keys(book));
  const faults = targets.map((target) => ({
    id: target.id,
    ...faultCoverage(
      target,
      (feature) => coverage[target.id]?.[feature] !== undefined
    ),
  }));
  const bindings = (
    key:
      | 'unmonitored'
      | 'unreached'
      | 'unswept'
      | 'phases'
      | 'unsweptPhases'
      | 'uncheckedRecovery'
      | 'notFired'
      | 'fired'
      | 'missing'
      | 'withoutWork'
  ) =>
    faults.flatMap((target) =>
      target[key].map((name) => `${target.id} ${name}`)
    );
  return {
    unmonitored: bindings('unmonitored'),
    unreached: bindings('unreached'),
    unswept: bindings('unswept'),
    phases: bindings('phases'),
    unsweptPhases: bindings('unsweptPhases'),
    uncheckedRecovery: bindings('uncheckedRecovery'),
    notFired: bindings('notFired'),
    fired: bindings('fired'),
    faultPairs: faults.reduce((sum, { pairs }) => sum + pairs, 0),
    unusedFaults: bindings('missing'),
    faultsWithoutWork: bindings('withoutWork'),
    behaviours: coverageCounts(features),
    targets: targets.filter(({ id }) => coverage[id] !== undefined).length,
    invariants: targets.reduce(
      (sum, { id, invariants }) =>
        sum +
        invariants.filter(
          (invariant) => coverage[id]?.[`inv:${invariant}`] !== undefined
        ).length,
      0
    ),
  };
}

function compared({
  history: { recent },
}: ExplorationState): Readonly<Record<string, number>> {
  const totals: Record<string, number> = {};
  for (const { comparisons } of recent)
    for (const [verdict, amount] of Object.entries(comparisons))
      totals[verdict] = (totals[verdict] ?? 0) + amount;
  return totals;
}

function explored(
  state: ExplorationState,
  { now, findings, targets }: EffectivenessFacts
): Effectiveness['explored'] {
  const { history } = state;
  const { scenarios, runnerMs } = exploredVolume(history);
  return {
    since: history.since,
    yield: productBugYield(findings, {
      since: history.since,
      scenarios,
      runnerHours: runnerMs / HOUR_MS,
    }),
    efficiency: explorationEfficiency(history, now),
    reached: sharesOf(state, targets),
    comparisons: compared(state),
    months: history.months,
    days: history.days,
  };
}

export function measureEffectiveness(facts: EffectivenessFacts): Effectiveness {
  const { now, findings, state, targets, regressions } = facts;
  return {
    schema: 'exploratory-effectiveness',
    version: 1,
    at: new Date(now).toISOString(),
    findings: measureFindings(findings),
    regressionCases: {
      all: regressions.length,
      fromFindings: regressions.filter(({ issue }) => issue !== null).length,
    },
    known: {
      faults: targets.reduce((sum, { faults }) => sum + faults.length, 0),
      targets: targets.length,
      invariants: targets.reduce(
        (sum, { invariants }) => sum + invariants.length,
        0
      ),
    },
    explored: state === null ? null : explored(state, facts),
  };
}

type Search = {
  readonly labels: readonly string[];
  readonly state?: 'open' | 'closed';
};

const PRODUCT_BUG = labelFor('finding', 'product-bug');
const SEARCHES: Readonly<Record<string, Search>> = {
  'All exploratory findings': { labels: [] },
  'Confirmed product bugs': { labels: [PRODUCT_BUG] },
  'Open product bugs': { labels: [PRODUCT_BUG], state: 'open' },
  'Product bugs fixed and verified on main': {
    labels: [PRODUCT_BUG, labelFor('resolution', 'fixed')],
    state: 'closed',
  },
  'Product bugs found by injecting faults': {
    labels: [PRODUCT_BUG, labelFor('exploratory', 'fault-injection')],
  },
  'Simulator defects': { labels: [labelFor('finding', 'simulator-bug')] },
  'Never classified': { labels: [labelFor('finding', 'unconfirmed')] },
  'False positives': { labels: [labelFor('finding', 'false-positive')] },
  'Found by comparing with a real stack': {
    labels: [labelFor('exploratory', 'cross-fidelity')],
  },
  'Came back after a fix': { labels: [LABELS.returned] },
};

function query({ labels, state }: Search): string {
  return [
    'is:issue',
    ...(state === undefined ? [] : [`is:${state}`]),
    ...[LABELS.source, ...labels].map((label) => `label:"${label}"`),
    `-label:"${LABELS.selfTest}"`,
  ].join(' ');
}

function searchLines(repository: string): readonly string[] {
  return Object.entries(SEARCHES).map(
    ([name, search]) =>
      `- [${name}](https://github.com/${repository}/issues?q=${encodeURIComponent(query(search))}): \`${query(search)}\``
  );
}

function percent(share: number | null): string {
  return share === null
    ? 'not known yet'
    : `${String(Math.round(share * 100))}%`;
}

function rate(value: number | null): string {
  return value === null
    ? 'not known yet'
    : String(Number(value.toPrecision(2)));
}

function span(hours: Hours): string {
  return hours === null
    ? 'not known yet'
    : `${hours.median.toFixed(1)} h (worst ${hours.worst.toFixed(1)} h, ${String(hours.count)} findings)`;
}

function shrinkingText(shrinking: FindingsEffectiveness['shrinking']): string {
  return shrinking === null
    ? 'not known yet'
    : `from ${String(shrinking.steps)} to ${String(shrinking.shortenedTo)} steps (median of ${String(shrinking.findings)}); ${String(shrinking.outOfTime)} ran out of time`;
}

function findingLines({
  findings: measured,
  regressionCases,
}: Effectiveness): readonly string[] {
  const { productBugs, remediation, signal, byClassification } = measured;
  const kinds = Object.entries(byClassification)
    .filter(([, amount]) => amount > 0)
    .map(([kind, amount]) => `${String(amount)} ${kind}`);
  return [
    `- Unique findings: ${String(measured.unique)} (${kinds.join(', ') || 'none'})`,
    `- Confirmed product bugs: ${String(productBugs.confirmed)}; fixed and verified on main: ${String(productBugs.verifiedFixed)} (${percent(signal.verifiedFixRate)}); open: ${String(productBugs.open)}; closed but not verified: ${String(productBugs.closedUnverified)}`,
    `- Waiting for a classification, and in none of the rates below: ${String(signal.pending)}`,
    `- Judged findings that were product bugs: ${percent(signal.productBugPrecision)}; worth acting on: ${percent(signal.actionableRate)}; false: ${percent(signal.falsePositiveRate)}`,
    `- Findings that replays reproduced: ${percent(signal.reproductionRate)}; replays that failed the same way: ${percent(signal.replaySuccessRate)}`,
    `- Recordings shortened: ${shrinkingText(measured.shrinking)}`,
    `- Issues that repeated another one: ${percent(signal.duplicateRate)}; sightings per finding: ${rate(signal.occurrencesPerFinding)}`,
    `- Regression cases: ${String(regressionCases.all)}, of them ${String(regressionCases.fromFindings)} from findings with an issue`,
    `- From discovery to issue: ${span(remediation.hoursToIssue)}`,
    `- From discovery to classification: ${span(remediation.hoursToClassification)}`,
    `- From discovery to merged fix: ${span(remediation.hoursToMergedFix)}`,
    `- From merged fix to verified on main: ${span(remediation.hoursFromFixToVerified)}`,
    `- Closed too early and reopened: ${String(remediation.reopened)}; came back after a fix: ${String(remediation.returned)}`,
  ];
}

function efficiencyLines(
  efficiency: ExplorationEfficiency | null
): readonly string[] {
  if (efficiency === null) return ['- Nothing ran in the last 48 hours'];
  return [
    `- Since ${efficiency.from}: exploring ${percent(efficiency.uptime)} of the time, with ${rate(efficiency.lanesPerRunner)} lanes at work per runner and ${percent(efficiency.timeInScenarios)} of their time in scenarios`,
    `- Per runner-hour: ${count(efficiency.statesPerRunnerHour)} states and ${count(efficiency.transitionsPerRunnerHour)} transitions, each counted once per generation`,
    `- Runners that stopped early because other work was waiting: ${String(efficiency.stoppedEarly)} of ${String(efficiency.runners)}; lost: ${String(efficiency.lostRunners)}`,
  ];
}

function volumeRows(periods: readonly Period[]): readonly string[][] {
  return periods.map(({ period, generations, volume }) => [
    period,
    count(generations),
    (volume.runnerMs / HOUR_MS).toFixed(1),
    count(volume.batches),
    count(volume.scenarios),
    count(volume.commands),
    count(volume.invariantChecks),
    count(volume.schedules),
    count(volume.novel),
    perSecond(volume.scenarios, volume.runnerMs),
    perSecond(volume.commands, volume.runnerMs),
  ]);
}

const VOLUME_HEADS = [
  'Period',
  'Generations',
  'Runner-hours',
  'Seeds',
  'Scenarios',
  'Commands',
  'Invariant checks',
  'Schedules',
  'New behaviours',
  'Scenarios per second',
  'Commands per second',
] as const;

function faultGaps(label: string, gaps: readonly string[]): readonly string[] {
  if (gaps.length === 0) return [];
  const limit = 8;
  const extra =
    gaps.length > limit ? ` and ${String(gaps.length - limit)} more` : '';
  return [`- ${label} include ${gaps.slice(0, limit).join(', ')}${extra}`];
}

function explorationLines({
  explored: known,
  known: all,
}: Effectiveness): readonly string[] {
  if (known === null) return ['No exploration is recorded yet.'];
  const { reached, yield: bugs } = known;
  return [
    `- Product bugs found since ${known.since}: ${String(bugs.found)}; per million scenarios: ${rate(bugs.perMillionScenarios)}; per runner-hour: ${rate(bugs.perRunnerHour)}`,
    `- Reached so far: ${String(reached.targets)} of ${String(all.targets)} targets and ${String(reached.invariants)} of ${String(all.invariants)} invariants`,
    `- A regular command followed ${String(all.faults - reached.unusedFaults.length - reached.faultsWithoutWork.length)} of ${String(all.faults)} fault actions across ${String(reached.faultPairs)} distinct pairs`,
    `- Confirmed injections for ${String(reached.fired.length)} of ${String(all.faults - reached.unmonitored.length)} monitored fault actions. ${String(reached.unmonitored.length)} lack monitoring evidence.`,
    ...faultGaps('Faults missing a confirmed sweep', reached.unswept),
    `- Targeted sweeps confirmed ${String(reached.phases.length - reached.unsweptPhases.length)} of ${String(reached.phases.length)} observed fault and operation phase combinations.`,
    ...faultGaps(
      'Operation phases still missing a confirmed sweep',
      reached.unsweptPhases
    ),
    ...faultGaps(
      'Confirmed sweeps missing recovery checks',
      reached.uncheckedRecovery
    ),
    ...faultGaps('Reached faults that never fired', reached.notFired),
    ...faultGaps('Monitored faults never reached', reached.unreached),
    ...faultGaps('Unused faults', reached.unusedFaults),
    ...faultGaps(
      'Faults without a following command',
      reached.faultsWithoutWork
    ),
    reachedLine(reached.behaviours),
    comparisonLine(known.comparisons),
    ...efficiencyLines(known.efficiency),
    '',
    ...table(
      VOLUME_HEADS,
      volumeRows([...known.months, ...known.days.slice(-DAYS_SHOWN)])
    ),
    '',
    'Seconds and hours are those of a whole runner, which plays several lanes at once.',
  ];
}

export function effectivenessReport(
  repository: string,
  effectiveness: Effectiveness
): string {
  return [
    '### What Exploratory Testing achieves',
    '',
    ...findingLines(effectiveness),
    '',
    '#### What it explores',
    '',
    ...explorationLines(effectiveness),
    '',
    '#### Where to look',
    '',
    ...searchLines(repository),
    '',
  ].join('\n');
}
