import { assert } from '@platform/assert-shared/singleton';
import type { Objective, Operator, Sli, Slo } from './model';
import type { WindowBounds } from './window';
import { parseDuration, windowBounds, withinBounds } from './window';

export type Measurement =
  | {
      readonly kind: 'events';
      readonly events: readonly {
        readonly atMs: number;
        readonly good: boolean;
        readonly slow?: readonly string[];
      }[];
    }
  | {
      readonly kind: 'samples';
      readonly samples: readonly {
        readonly atMs: number;
        readonly value: number;
      }[];
    }
  | {
      readonly kind: 'totals';
      readonly good: number;
      readonly total: number;
    };

export type Evaluation = {
  readonly met: boolean;
  readonly observed: number | null;
  readonly target: number;
  readonly considered: number;
  readonly detail: string;
  readonly noEvidence?: true;
};

export type EvaluateInput = {
  readonly slo: Slo;
  readonly sli: Sli;
  readonly objective: Objective;
  readonly measurement: Measurement;
  readonly nowMs: number;
};

const EPSILON = 1e-9;

type Outcome = {
  readonly atMs: number;
  readonly good: boolean;
  readonly slow?: readonly string[];
};

export function compare(op: Operator, left: number, right: number): boolean {
  switch (op) {
    case 'lt':
      return left < right;
    case 'lte':
      return left <= right;
    case 'gt':
      return left > right;
    case 'gte':
      return left >= right;
  }
}

export function evaluateObjective(input: EvaluateInput): Evaluation {
  const { objective } = input;
  if (input.measurement.kind === 'totals') return evaluateTotals(input);
  const outcomes = toOutcomes(input);
  if (typeof outcomes === 'string') {
    return notMet(objective, 0, outcomes);
  }
  const bounds = windowBounds(input.slo, input.nowMs);
  const inWindow = outcomes.filter((o) => withinBounds(o.atMs, bounds));
  const span = describeBounds(bounds);
  if (inWindow.length === 0) {
    return {
      ...notMet(
        objective,
        0,
        `no evidence: no ${unitOf(input.sli)} in the window ${span}`
      ),
      noEvidence: true,
    };
  }
  const counted =
    input.slo.budgetingMethod === 'Timeslices'
      ? countSlices(inWindow, objective, bounds, input.slo)
      : countOccurrences(inWindow, goodWhen(input));
  if ('missing' in counted && counted.missing) {
    return {
      ...notMet(
        objective,
        inWindow.length,
        `incomplete evidence: ${counted.label} over ${span}`
      ),
      noEvidence: true,
    };
  }
  assert.positive(
    counted.total,
    'evaluated objective total count must be positive'
  );
  const observed = counted.good / counted.total;
  const met = observed + EPSILON >= objective.target;
  return {
    met,
    observed,
    target: objective.target,
    considered: inWindow.length,
    detail: `observed ${formatRatio(observed)} (${counted.label}) vs target ${formatRatio(objective.target)} over ${span}: ${met ? 'met' : 'not met'}`,
  };
}

function evaluateTotals(input: EvaluateInput): Evaluation {
  const { objective, sli, slo, measurement } = input;
  if (measurement.kind !== 'totals') return notMet(objective, 0, 'not totals');
  if (sli.metric.kind !== 'ratio') {
    return notMet(
      objective,
      0,
      `SLI ${sli.name} is a threshold indicator and is measured as samples, but the measure returned totals`
    );
  }
  if (slo.budgetingMethod !== 'Occurrences') {
    return notMet(
      objective,
      0,
      `totals can only be judged by Occurrences; SLO ${slo.name} is budgeted by ${slo.budgetingMethod}, which needs the events' times`
    );
  }
  const { good, total } = measurement;
  const span = describeBounds(windowBounds(slo, input.nowMs));
  if (
    !Number.isFinite(good) ||
    !Number.isFinite(total) ||
    good < 0 ||
    good > total
  ) {
    return notMet(
      objective,
      0,
      `invalid totals: ${String(good)} good of ${String(total)}`
    );
  }
  if (total === 0) {
    return {
      ...notMet(objective, 0, `no evidence: no events in the window ${span}`),
      noEvidence: true,
    };
  }
  const observed = good / total;
  const met = observed + EPSILON >= objective.target;
  return {
    met,
    observed,
    target: objective.target,
    considered: total,
    detail: `observed ${formatRatio(observed)} (${String(good)}/${String(total)} good events) vs target ${formatRatio(objective.target)} over ${span}: ${met ? 'met' : 'not met'}`,
  };
}

function toOutcomes(input: EvaluateInput): readonly Outcome[] | string {
  const { sli, objective, measurement } = input;
  if (measurement.kind === 'totals') return 'totals are judged separately';
  if (sli.metric.kind === 'ratio') {
    if (measurement.kind !== 'events') {
      return `SLI ${sli.name} is a ratio indicator and is measured as events, but the measure returned ${measurement.kind}`;
    }
    return measurement.events;
  }
  if (measurement.kind !== 'samples') {
    return `SLI ${sli.name} is a threshold indicator and is measured as samples, but the measure returned ${measurement.kind}`;
  }
  const { op, value } = objective;
  if (op === null || value === null) {
    return `objective "${objective.displayName}" on threshold SLI ${sli.name} has no op and value`;
  }
  return measurement.samples.map((sample) => ({
    atMs: sample.atMs,
    good: compare(op, sample.value, value),
  }));
}

function countOccurrences(
  outcomes: readonly Outcome[],
  unit: string
): { readonly good: number; readonly total: number; readonly label: string } {
  const good = outcomes.filter((o) => o.good).length;
  return {
    good,
    total: outcomes.length,
    label: `${String(good)}/${String(outcomes.length)} ${unit}`,
  };
}

function goodWhen(input: EvaluateInput): string {
  const { op, value } = input.objective;
  return input.sli.metric.kind === 'ratio' || op === null || value === null
    ? 'good events'
    : `samples ${op} ${String(value)}`;
}

const DAY_MS = 86_400_000;

function utcDay(atMs: number): number {
  return Math.floor(atMs / DAY_MS);
}

function dailyCheckDays(
  bounds: WindowBounds,
  outcomes: readonly Outcome[],
  days: number
): number {
  const seen = new Set(outcomes.map(({ atMs }) => utcDay(atMs)));
  const today = utcDay(bounds.endMs);
  const last = seen.has(today) ? today : today - 1;
  return [...seen].filter((day) => day > last - days && day <= last).length;
}

function drillDays(
  bounds: WindowBounds,
  outcomes: readonly Outcome[],
  days: number
): number {
  return new Set(
    outcomes.map(({ atMs }) =>
      Math.min(days - 1, Math.floor((atMs - bounds.startMs) / DAY_MS))
    )
  ).size;
}

export function evidenceScheduleIssue(slo: Slo, days: number): string | null {
  const schedule = slo.labels['evidence-schedule'];
  if (schedule === undefined) return null;
  const [only] = schedule;
  if (schedule.length === 1 && only === 'every-slice') return null;
  if (
    schedule.length !== 1 ||
    days !== 7 ||
    (only !== 'daily' && only !== 'two-days-per-week')
  ) {
    return `Invalid evidence schedule for ${slo.name}`;
  }
  return null;
}

function checkSchedule(
  slo: Slo,
  days: number
): 'daily' | 'two-days-per-week' | null {
  const issue = evidenceScheduleIssue(slo, days);
  if (issue !== null) throw new Error(issue);
  const schedule = slo.labels['evidence-schedule'];
  if (schedule === undefined) return null;
  const [only] = schedule;
  if (only === 'every-slice') return null;
  return only === 'daily' || only === 'two-days-per-week' ? only : null;
}

function missingCheckDays(
  slo: Slo,
  bounds: WindowBounds,
  outcomes: readonly Outcome[]
) {
  const nominal = parseDuration(slo.timeWindow.duration);
  const days =
    nominal === null
      ? Math.ceil((bounds.endMs - bounds.startMs) / DAY_MS)
      : nominal / DAY_MS;
  const schedule = checkSchedule(slo, days);
  if (schedule === null) return null;
  const required = schedule === 'daily' ? days : 2;
  const seen =
    schedule === 'daily'
      ? dailyCheckDays(bounds, outcomes, days)
      : drillDays(bounds, outcomes, days);
  if (seen >= required) return null;
  return {
    good: 0,
    total: required,
    missing: true as const,
    label: `${String(seen)}/${String(required)} required check days`,
  };
}

function unreportedSlices(
  reported: readonly number[],
  bounds: WindowBounds,
  sliceMs: number
): number {
  assert.positive(sliceMs, 'unreportedSlices slice duration must be positive');
  const first = Math.ceil(bounds.startMs / sliceMs);
  const end = Math.floor(bounds.endMs / sliceMs);
  const whole = reported.filter((index) => index >= first && index < end);
  return Math.max(0, end - first - whole.length);
}

type SliceTally = { good: number; total: number; slow: Set<string> };

function bucketSlices(
  outcomes: readonly Outcome[],
  sliceMs: number,
  bounds: WindowBounds
): Map<number, SliceTally> {
  assert.positive(sliceMs, 'bucketSlices slice duration must be positive');
  const newest = Math.ceil(bounds.endMs / sliceMs) - 1;
  const slices = new Map<number, SliceTally>();
  for (const outcome of outcomes) {
    const index = Math.min(newest, Math.floor(outcome.atMs / sliceMs));
    const slice = slices.get(index) ?? { good: 0, total: 0, slow: new Set() };
    slice.total += 1;
    if (outcome.good) slice.good += 1;
    for (const check of outcome.slow ?? []) slice.slow.add(check);
    slices.set(index, slice);
  }
  return slices;
}

function spoiledBy(
  spoiled: readonly { readonly slow: ReadonlySet<string> }[],
  unreported: number
): string {
  const byCheck = new Map<string, number>();
  for (const slice of spoiled)
    for (const check of slice.slow)
      byCheck.set(check, (byCheck.get(check) ?? 0) + 1);
  if (byCheck.size === 0) return '';
  const parts = [...byCheck]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([check, count]) => `${check} ${String(count)}`);
  if (unreported > 0) parts.push(`no report ${String(unreported)}`);
  return `; bad slices by check: ${parts.join(', ')}`;
}

function countSlices(
  outcomes: readonly Outcome[],
  objective: Objective,
  bounds: WindowBounds,
  slo: Slo
): {
  readonly good: number;
  readonly total: number;
  readonly label: string;
  readonly missing?: true;
} {
  const sliceMs = parseDuration(objective.timeSliceWindow ?? '');
  const sliceTarget = objective.timeSliceTarget;
  if (sliceMs === null || sliceTarget === null) {
    throw new Error(
      `openslo: Timeslices objective "${objective.displayName}" has no timeSliceWindow/timeSliceTarget`
    );
  }
  const schedule = slo.labels['evidence-schedule'];
  const slices = bucketSlices(outcomes, sliceMs, bounds);
  const gap = missingCheckDays(slo, bounds, outcomes);
  if (gap) return gap;
  const total =
    schedule?.[0] === 'every-slice'
      ? slices.size + unreportedSlices([...slices.keys()], bounds, sliceMs)
      : slices.size;
  const kept: SliceTally[] = [];
  const spoiled: SliceTally[] = [];
  for (const slice of slices.values()) {
    assert.positive(
      slice.total,
      'bucketed time slice must contain at least one event'
    );
    if (slice.good / slice.total + EPSILON >= sliceTarget) kept.push(slice);
    else spoiled.push(slice);
  }
  return {
    good: kept.length,
    total,
    label: `${String(kept.length)}/${String(total)} good ${objective.timeSliceWindow ?? ''} slices at ${formatRatio(sliceTarget)}, ${String(outcomes.length)} events${spoiledBy(spoiled, total - slices.size)}`,
  };
}

function notMet(
  objective: Objective,
  considered: number,
  detail: string
): Evaluation {
  return {
    met: false,
    observed: null,
    target: objective.target,
    considered,
    detail,
  };
}

function unitOf(sli: Sli): string {
  return sli.metric.kind === 'ratio' ? 'events' : 'samples';
}

function formatRatio(ratio: number): string {
  return String(Number(ratio.toPrecision(6)));
}

function describeBounds(bounds: WindowBounds): string {
  return `[${isoOf(bounds.startMs)}, ${isoOf(bounds.endMs)}]`;
}

function isoOf(ms: number): string {
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15
    ? new Date(ms).toISOString()
    : String(ms);
}
