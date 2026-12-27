import type {
  ScenarioOutcome,
  TimelineEntry,
} from '@platform/deterministic-scenario-shared/outcome';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import {
  commandsOf,
  TOGETHER,
} from '@platform/deterministic-scenario-shared/system-definition';
import type {
  DecisionPlan,
  NetworkPick,
  SchedulePick,
} from '@platform/test-runtime-shared/decisions';

type Removed = {
  readonly sent: ScenarioOutcome['decisions']['sent'];
  readonly entries: readonly TimelineEntry[];
};

function movedChoices(
  picks: readonly SchedulePick[],
  { entries }: Removed
): readonly SchedulePick[] {
  return picks.flatMap((pick) => {
    let shift = 0;
    for (const { choices } of entries) {
      if (pick.at >= choices.to) shift += choices.to - choices.from;
      else if (pick.at >= choices.from) return [];
    }
    return [{ ...pick, at: pick.at - shift }];
  });
}

function movedMessages(
  picks: readonly NetworkPick[],
  { sent, entries }: Removed
): readonly NetworkPick[] {
  return picks.flatMap((pick) => {
    const own = sent.flatMap(({ link }, at) =>
      link === pick.link ? [at] : []
    );
    const at = own[pick.nth] ?? sent.length;
    if (entries.some(({ messages }) => at >= messages.from && at < messages.to))
      return [];
    const gone = own.filter(
      (earlier) =>
        earlier < at &&
        entries.some(
          ({ messages }) => earlier >= messages.from && earlier < messages.to
        )
    );
    return [{ ...pick, nth: pick.nth - gone.length }];
  });
}

function movedPlan(plan: DecisionPlan, removed: Removed): DecisionPlan {
  const { schedule, network } = plan;
  return {
    ...(schedule === undefined
      ? {}
      : {
          schedule: {
            rest: schedule.rest,
            picks: movedChoices(schedule.picks, removed),
          },
        }),
    ...(network === undefined
      ? {}
      : {
          network: {
            rest: network.rest,
            picks: movedMessages(network.picks, removed),
          },
        }),
  };
}

export function keepingSteps(
  outcome: ScenarioOutcome,
  kept: readonly number[]
): readonly Scenario[] {
  const { scenario, timeline } = outcome;
  const stays = new Set(kept);
  const plain = {
    ...scenario,
    steps: scenario.steps.filter((_step, at) => stays.has(at)),
  };
  if (scenario.decisions === null) return [plain];
  const moved = movedPlan(scenario.decisions, {
    sent: outcome.decisions.sent,
    entries: timeline.filter((_entry, at) => !stays.has(at)),
  });
  return [{ ...plain, decisions: moved }, plain];
}

export function withoutOverlap(scenario: Scenario): readonly Scenario[] {
  const { steps } = scenario;
  const overlapping = steps.flatMap(({ action }, at) =>
    action === TOGETHER ? [at] : []
  );
  if (overlapping.length === 0) return [];
  return [
    { ...scenario, steps: steps.flatMap(commandsOf) },
    ...overlapping.map((only) => ({
      ...scenario,
      steps: steps.flatMap((step, at) =>
        at === only ? commandsOf(step) : [step]
      ),
    })),
  ];
}
