import { present } from '@platform/assert-shared/present';
import {
  commutes,
  type DecisionLog,
  type ScheduleDecision,
  type SchedulePick,
} from '@platform/test-runtime-shared/decisions';
import type {
  FaultPhase,
  FaultSites,
} from '@platform/test-runtime-shared/fault-sites';
import { createRng, type Rng } from '@platform/test-runtime-shared/rng';
import type { TraceRecord } from '@platform/test-runtime-shared/trace';
import { checksum } from './digest';
import type { ScenarioFailure } from './failure';
import type { Scenario } from './scenario';

type Span = { readonly from: number; readonly to: number };

export type TimelineEntry = {
  readonly sites?: FaultSites;
  readonly step: number;
  readonly action: string;
  readonly args: readonly unknown[];
  readonly fromMs: number;
  readonly toMs: number;
  readonly changed: readonly string[];
  readonly messages: Span;
  readonly choices: Span;
};

type CommandCounts = {
  readonly applied: number;
  readonly skipped: number;
  readonly idle: number;
};

export type Deadlines = {
  readonly at: number;
  readonly delaysMs: readonly number[];
};

export type ScenarioOutcome = {
  readonly deadlines?: readonly Deadlines[];
  readonly scenario: Scenario;
  readonly failure: ScenarioFailure | null;
  readonly decisions: DecisionLog;
  readonly timeline: readonly TimelineEntry[];
  readonly trace: readonly TraceRecord[];
  readonly observed: unknown;
  readonly features: readonly string[];
  readonly unsupported?: Readonly<Record<string, string>> | undefined;
  readonly checks: Readonly<Record<string, number>>;
  readonly commands: CommandCounts;
  readonly virtualMs: number;
  readonly starvedAdvances: number;
};

type Skips = { skippedAsIndependent: number };

function* taskChoices(
  decision: ScheduleDecision,
  skips?: Skips
): Generator<SchedulePick> {
  for (let index = decision.size - 1; index >= 0; index--) {
    if (index === decision.index) continue;
    if (decision.index === 0 && commutes(decision, index)) {
      if (skips) skips.skippedAsIndependent++;
      continue;
    }
    yield { at: decision.at, index };
  }
}

function spread<T>(items: T[], rng: Rng): T[] {
  if (items.length < 3) return items;
  const interior = items
    .slice(1, -1)
    .map((item) => ({ item, rank: rng.next() }))
    .sort((a, b) => a.rank - b.rank);
  return [
    ...items.slice(0, 1),
    ...items.slice(-1),
    ...interior.map(({ item }) => item),
  ];
}

function racingSteps(outcome: ScenarioOutcome, from: number) {
  const {
    timeline,
    decisions: { schedule },
  } = outcome;
  const rng = createRng(outcome.scenario.seed).fork('schedule changes');
  let at = from;
  function through(end: number) {
    const choices: ScheduleDecision[] = [];
    for (let index = at; index < end; index++) {
      const decision = schedule[index];
      if (decision && decision.size > 1) choices.push(decision);
    }
    at = Math.max(at, end);
    return spread(choices, rng);
  }
  const setup = through(timeline[0]?.choices.from ?? 0);
  const steps = timeline
    .map(({ choices }) => through(choices.to))
    .filter((row) => row.length > 0);
  const settlement = through(schedule.length);
  if (from > 0) steps.reverse();
  const work = spread(steps, rng);
  return [...work.slice(0, 2), settlement, setup, ...work.slice(2)];
}

function* interleave(
  rows: Generator<SchedulePick>[],
  bound: number
): Generator<SchedulePick> {
  const pending = new Set(rows);
  for (let round = 0; round < bound && pending.size > 0; round++) {
    for (const step of pending) {
      const pick = step.next();
      if (pick.done) pending.delete(step);
      else yield pick.value;
    }
  }
}

export function scheduleChanges(
  outcome: ScenarioOutcome,
  from: number,
  skips?: Skips
): Generator<SchedulePick> {
  const steps = racingSteps(outcome, from);
  const bound = outcome.decisions.schedule.reduce(
    (sum, choice) => sum + choice.size - 1,
    0
  );
  return interleave(
    steps.map((choices) =>
      interleave(
        choices.map((decision) => taskChoices(decision, skips)),
        bound
      )
    ),
    bound
  );
}

export function executionDigest(outcome: ScenarioOutcome): string {
  return checksum(
    JSON.stringify([
      outcome.timeline,
      ...(outcome.deadlines?.length ? [outcome.deadlines] : []),
      outcome.observed,
      outcome.trace,
      outcome.decisions.schedule,
      outcome.decisions.sent,
      outcome.virtualMs,
      outcome.failure?.fingerprint ?? null,
    ])
  );
}

function firstDifferent(left: readonly unknown[], right: readonly unknown[]) {
  const common = Math.min(left.length, right.length);
  for (let at = 0; at < common; at++)
    if (JSON.stringify(left[at]) !== JSON.stringify(right[at])) return at;
  return left.length === right.length ? null : common;
}

export function firstDivergence(
  left: ScenarioOutcome,
  right: ScenarioOutcome
): string {
  const choice = firstDifferent(
    left.decisions.schedule,
    right.decisions.schedule
  );
  if (choice !== null) return `scheduler choice ${String(choice)}`;
  const send = firstDifferent(left.decisions.sent, right.decisions.sent);
  if (send !== null) return `network send ${String(send)}`;
  if (JSON.stringify(left.deadlines) !== JSON.stringify(right.deadlines))
    return 'pending deadlines';
  for (const [at, entry] of left.timeline.entries()) {
    if (JSON.stringify(entry) !== JSON.stringify(right.timeline[at]))
      return `step ${String(at)} ${entry.action}`;
  }
  for (const [at, record] of left.trace.entries()) {
    if (JSON.stringify(record) !== JSON.stringify(right.trace[at]))
      return `trace event ${record.type}`;
  }
  return left.failure?.fingerprint === right.failure?.fingerprint
    ? 'final observation'
    : 'failure';
}

export function rankedBranches<T>(capacity: number) {
  const rows: T[][] = [];
  let size = 0;
  return {
    pending: () => size > 0,
    add(candidate: T, rank: number) {
      if (rank >= capacity) return;
      if (size === capacity) {
        rows.length = rows.findLastIndex((row) => row?.length) + 1;
        if (rank >= rows.length - 1) return;
        present(rows.at(-1), 'last branch').pop();
        size--;
      }
      const row = rows[rank] ?? [];
      row.push(candidate);
      rows[rank] = row;
      size++;
    },
    next() {
      if (!size) return undefined;
      const row = present(
        rows.find((r) => r?.length),
        'pending branch'
      );
      const result = row.shift();
      size--;
      if (!size) rows.length = 0;
      return result;
    },
  };
}

export function deadlineOffsets(delay: number): number[] {
  return Number.isInteger(delay)
    ? [delay, delay - 1, delay + 1]
    : [Math.floor(delay), Math.ceil(delay)];
}

export type FaultCounts = {
  candidates: number;
  explored: number;
  skipped: number;
  fired: number;
  recovered: number;
  unconfirmed: number;
};

export function faultCounts(): FaultCounts {
  return {
    candidates: 0,
    explored: 0,
    skipped: 0,
    fired: 0,
    recovered: 0,
    unconfirmed: 0,
  };
}

export type FaultReport = Readonly<FaultCounts> & {
  readonly paired: number;
  readonly raced: number;
  readonly timed: number;
  readonly confirmedDeadlines: number;
  readonly confirmedRaces: number;
  readonly confirmedPairs: number;
  readonly timedPairs: number;
  readonly confirmedTimedPairs: number;
  readonly byPhase: readonly (Readonly<FaultCounts> & {
    readonly action: string;
    readonly phase: FaultPhase;
  })[];
  readonly byFault: Readonly<Record<string, Readonly<FaultCounts>>>;
  readonly complete: boolean;
  readonly failures: readonly ScenarioOutcome[];
};

export type FaultAttempt = {
  readonly outcome: ScenarioOutcome;
  readonly applied: boolean;
  readonly fired: boolean;
};

function countFaultAttempt(
  counts: FaultCounts,
  result: FaultAttempt & { recovered: boolean }
): void {
  counts.explored++;
  if (result.recovered) counts.recovered++;
  if (!result.applied) counts.skipped++;
  else if (result.fired) counts.fired++;
  else counts.unconfirmed++;
}

type Injection = {
  readonly action: string;
  readonly phase?: FaultPhase | undefined;
};
type PhaseCounts = FaultCounts & { action: string; phase: FaultPhase };

export function injectionCounters(recovery: readonly string[]) {
  const tally = faultCounts();
  const byFault = new Map<string, FaultCounts>();
  const byPhase = new Map<string, PhaseCounts>();
  function counts({ action, phase }: Injection) {
    const fault = byFault.get(action) ?? faultCounts();
    byFault.set(action, fault);
    if (!phase) return [tally, fault];
    const key = `${action}@${phase}`;
    const row = byPhase.get(key) ?? { action, phase, ...faultCounts() };
    byPhase.set(key, row);
    return [tally, fault, row];
  }
  return {
    tally,
    byFault,
    byPhase,
    register(injection: Injection) {
      for (const row of counts(injection)) row.candidates++;
    },
    record(injection: Injection, attempt: FaultAttempt) {
      const { fired, outcome } = attempt;
      const recovered =
        fired &&
        !outcome.failure &&
        recovery.length > 0 &&
        recovery.every((id) => (outcome.checks[id] ?? 0) > 0);
      const result = { ...attempt, recovered };
      for (const row of counts(injection)) countFaultAttempt(row, result);
    },
  };
}
