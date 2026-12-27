import { rankedBranches } from '@platform/deterministic-scenario-shared/fault-exploration';
import {
  type ScenarioOutcome,
  scheduleChanges,
} from '@platform/deterministic-scenario-shared/outcome';
import {
  atDeadline,
  deadlineChanges,
  reachedDeadline,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import {
  commutes,
  type DecisionPlan,
  type SchedulePick,
} from '@platform/test-runtime-shared/decisions';

export type ScheduleExploration = {
  readonly target: ScenarioTarget;
  readonly scenario: Scenario;
  readonly deviations: 1 | 2;
  readonly maxSchedules: number;
  readonly expired: () => boolean;
  readonly limits: ExecutionLimits | null;
  readonly observe?: (outcome: ScenarioOutcome) => void;
};

export type ScheduleReport = {
  readonly explored: number;
  readonly skippedAsIndependent: number;
  readonly complete: boolean;
  readonly failures: readonly ScenarioOutcome[];
};

function planOf(base: Scenario, picks: readonly SchedulePick[]): DecisionPlan {
  return {
    schedule: { rest: 'first', picks },
    network: base.decisions?.network ?? { rest: 'reliable', picks: [] },
  };
}

export { commutes };

type Order = readonly SchedulePick[];

function scheduleQueue({ maxSchedules, deviations }: ScheduleExploration) {
  const singles: Order[] = [[]];
  const doubles = rankedBranches<Order>(maxSchedules);
  const skips = { skippedAsIndependent: 0 };
  let candidates = 1;
  function extend(outcome: ScenarioOutcome, picks: Order) {
    if (picks.length >= deviations) return;
    const from = (picks.at(-1)?.at ?? -1) + 1;
    let rank = 0;
    for (const pick of scheduleChanges(outcome, from, skips)) {
      candidates++;
      if (picks.length === 0) singles.push([pick]);
      else doubles.add([...picks, pick], rank);
      if (++rank >= maxSchedules) break;
    }
  }
  return {
    extend,
    next: (turn: number) =>
      turn > 0 && turn % 3 === 0 && doubles.pending()
        ? doubles.next()
        : (singles.shift() ?? doubles.next()),
    summary: (explored: number) => ({
      ...skips,
      explored,
      complete: candidates === explored,
    }),
  };
}

export async function exploreSchedules(
  search: ScheduleExploration
): Promise<ScheduleReport> {
  const queue = scheduleQueue(search);
  const failures = new Map<string, ScenarioOutcome>();
  let explored = 0;
  for (let turn = 0; turn < search.maxSchedules; turn++) {
    const picks = queue.next(turn);
    if (picks === undefined || search.expired()) break;
    const outcome = await replayScenario(
      search.target,
      { ...search.scenario, decisions: planOf(search.scenario, picks) },
      search.limits
    );
    explored += 1;
    if (picks.length > 0) search.observe?.(outcome);
    if (outcome.failure === null) queue.extend(outcome, picks);
    else {
      const { fingerprint } = outcome.failure;
      if (!failures.has(fingerprint)) failures.set(fingerprint, outcome);
    }
  }
  return { ...queue.summary(explored), failures: [...failures.values()] };
}

export async function exploreDeadlines(search: {
  readonly target: ScenarioTarget;
  readonly base: ScenarioOutcome;
  readonly maxReplays: number;
  readonly expired: () => boolean;
  readonly limits: ExecutionLimits | null;
  readonly observe?: (outcome: ScenarioOutcome) => void;
}) {
  const { target, base, limits } = search;
  const failures = new Map<string, ScenarioOutcome>();
  let explored = 0;
  let reached = 0;
  let complete = true;
  for (const change of deadlineChanges(target, base)) {
    if (explored >= search.maxReplays || search.expired()) {
      complete = false;
      break;
    }
    explored++;
    const outcome = await replayScenario(
      target,
      atDeadline(base.scenario, change),
      limits
    );
    if (reachedDeadline(outcome, change)) reached++;
    search.observe?.(outcome);
    if (outcome.failure) failures.set(outcome.failure.fingerprint, outcome);
  }
  return {
    explored,
    reached,
    complete: complete && explored > 0,
    failures: [...failures.values()],
  };
}
