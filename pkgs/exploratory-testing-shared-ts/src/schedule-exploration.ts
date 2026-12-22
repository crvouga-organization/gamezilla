import type { ScenarioOutcome } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { Scenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import type {
  DecisionLog,
  DecisionPlan,
  ScheduleDecision,
  SchedulePick,
} from '@pkgs/harness-root-shared-ts/decisions';

export type ScheduleExploration = {
  readonly target: ScenarioTarget;
  readonly scenario: Scenario;
  readonly deviations: 1 | 2;
  readonly maxSchedules: number;
  readonly now: () => number;
  readonly deadlineMs: number;
  readonly limits: ExecutionLimits | null;
};

export type ScheduleReport = {
  readonly explored: number;
  readonly skippedAsIndependent: number;
  readonly complete: boolean;
  readonly failures: readonly ScenarioOutcome[];
};

function planOf(picks: readonly SchedulePick[]): DecisionPlan {
  return {
    schedule: { rest: 'first', picks },
    network: { rest: 'reliable', picks: [] },
  };
}

export function commutes(decision: ScheduleDecision, index: number): boolean {
  const moved = decision.scopes[index] ?? '';
  if (moved === '') return false;
  return decision.scopes
    .slice(0, index)
    .every((scope) => scope !== '' && scope !== moved);
}

function deviationsAfter(
  log: DecisionLog,
  picks: readonly SchedulePick[]
): {
  readonly next: readonly (readonly SchedulePick[])[];
  readonly independent: number;
} {
  const last = picks.at(-1)?.at ?? -1;
  const next: (readonly SchedulePick[])[] = [];
  let independent = 0;
  for (const decision of log.schedule) {
    if (decision.at <= last) continue;
    for (let index = 1; index < decision.size; index++) {
      if (commutes(decision, index)) independent += 1;
      else next.push([...picks, { at: decision.at, index }]);
    }
  }
  return { next, independent };
}

export async function exploreSchedules(
  search: ScheduleExploration
): Promise<ScheduleReport> {
  const frontier: (readonly SchedulePick[])[] = [[]];
  const failures = new Map<string, ScenarioOutcome>();
  let explored = 0;
  let skippedAsIndependent = 0;
  let queued = 0;
  for (let turn = 0; turn < search.maxSchedules; turn++) {
    const picks = frontier[turn];
    if (picks === undefined || search.now() >= search.deadlineMs) break;
    const outcome = await replayScenario(
      search.target,
      { ...search.scenario, decisions: planOf(picks) },
      search.limits
    );
    explored += 1;
    if (outcome.failure !== null) {
      const { fingerprint } = outcome.failure;
      if (!failures.has(fingerprint)) failures.set(fingerprint, outcome);
      continue;
    }
    if (picks.length >= search.deviations) continue;
    const { next, independent } = deviationsAfter(outcome.decisions, picks);
    skippedAsIndependent += independent;
    const room = search.maxSchedules - frontier.length;
    queued += Math.max(0, next.length - room);
    frontier.push(...next.slice(0, Math.max(0, room)));
  }
  return {
    explored,
    skippedAsIndependent,
    complete: queued === 0 && explored === frontier.length,
    failures: [...failures.values()],
  };
}
