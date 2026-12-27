import { present } from '@platform/assert-shared/present';
import type { SchedulePick } from '@platform/test-runtime-shared/decisions';
import type {
  FaultPhase,
  FaultSite,
} from '@platform/test-runtime-shared/fault-sites';
import { canonicalJsonStringify } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import {
  changeDelivery,
  type DeliveryChange,
  delivered,
  deliveryChanges,
} from './network-exploration';
import {
  type FaultAttempt,
  type FaultReport,
  injectionCounters,
  rankedBranches,
  type ScenarioOutcome,
  scheduleChanges,
} from './outcome';
import {
  atDeadline,
  type DeadlineChange,
  deadlineChanges,
  reachedDeadline,
  replayScenario,
} from './replay';
import type { Scenario, ScenarioStep } from './scenario';
import type { ExecutionLimits, ScenarioTarget } from './target';

export { FAULT_PHASES } from '@platform/test-runtime-shared/fault-sites';
export {
  type FaultCounts,
  type FaultReport,
  faultCounts,
  rankedBranches,
} from './outcome';

type ActionChange = {
  readonly kind: 'action';
  readonly group: string;
  readonly at: number;
  readonly site: FaultSite;
};

type Change = ActionChange | DeliveryChange;

type FaultFilter = {
  readonly only?: string | undefined;
  readonly phase?: FaultPhase | undefined;
};

export type FaultSearch = FaultFilter & {
  readonly target: ScenarioTarget;
  readonly base: ScenarioOutcome;
  readonly maxReplays: number;
  readonly pairs?: boolean;
  readonly races?: boolean;
  readonly deadlines?: boolean;
  readonly second?: FaultFilter | undefined;
  readonly expired: () => boolean;
  readonly limits: ExecutionLimits | null;
  readonly observe?: (outcome: ScenarioOutcome) => void;
};

function addSites(
  changes: ActionChange[],
  target: ScenarioTarget,
  {
    group,
    index,
    sites,
  }: { group: string; index: number; sites: readonly FaultSite[] }
): void {
  for (const site of sites) {
    if (site.fired) continue;
    const at = site.placement === 'after' ? index + 1 : index;
    const picks = site.picks ?? 1;
    for (let pick = 0; pick < picks; pick++) {
      const args = site.picks === undefined ? site.args : [pick];
      if (target.accepts({ action: group, args }))
        changes.push({ kind: 'action', group, at, site: { ...site, args } });
    }
  }
}

function actionChanges(
  target: ScenarioTarget,
  base: ScenarioOutcome,
  only?: string
): ActionChange[] {
  const changes: ActionChange[] = [];
  const missing = target.gaps[base.scenario.fidelity]?.actions;
  for (const { name, fault } of target.actions) {
    if (fault === null || missing?.[name] !== undefined) continue;
    if (only !== undefined && name !== only) continue;
    for (const entry of base.timeline) {
      const sites = entry.sites?.[name];
      if (sites !== undefined)
        addSites(changes, target, { group: name, index: entry.step, sites });
    }
  }
  return changes;
}

function networkPlacements({ target, base, only, phase }: FaultSearch) {
  if (phase || (only !== undefined && only !== 'network')) return [];
  return deliveryChanges(target, base);
}

function placements(search: FaultSearch): Change[] {
  const { target, base, only, phase } = search;
  if (base.failure !== null || base.scenario.fidelity !== 'in-process')
    return [];
  const rng = createRng(base.scenario.seed).fork('fault placements');
  const all = [
    ...actionChanges(target, base, only).filter(
      (change) => !phase || change.site.phase === phase
    ),
    ...networkPlacements(search),
  ];
  const groups = Map.groupBy(all, (change) =>
    change.kind === 'action' && change.site.phase
      ? `${change.group}@${change.site.phase}`
      : change.group
  );
  const ranked = [...groups.values()].map((changes) => ({
    changes,
    rank: rng.next(),
  }));
  const ordered: Change[] = [];
  const groupsByRank = ranked
    .sort((a, b) => a.rank - b.rank)
    .map(({ changes }) => ({
      changes,
      start: Math.floor(rng.next() * changes.length),
    }));
  const rounds = groupsByRank.reduce(
    (max, { changes }) => Math.max(max, changes.length),
    0
  );
  for (let round = 0; round < rounds; round++) {
    for (const { changes, start } of groupsByRank) {
      if (changes.length === 0 || round >= changes.length) continue;
      const next = changes[(start + round) % changes.length];
      if (next !== undefined) ordered.push(next);
    }
  }
  return ordered;
}

function hit(
  outcome: ScenarioOutcome,
  at: number,
  step: ScenarioStep,
  phase: FaultPhase | undefined
): boolean {
  const key = canonicalJsonStringify([...step.args]);
  return (
    outcome.timeline[at]?.sites?.[step.action]?.some(
      (site) =>
        site.fired &&
        site.phase === phase &&
        canonicalJsonStringify([...site.args]) === key
    ) ?? false
  );
}

async function tryAction(
  { target, limits }: FaultSearch,
  scenario: Scenario,
  { group: action, at, site }: ActionChange
): Promise<FaultAttempt> {
  const { steps, target: _id, ...setup } = scenario;
  const injection = { action, args: site.args };
  const before = (site.placement ?? 'before') === 'before';
  let applied: boolean | undefined;
  let worked = true;
  const outcome = await target.play(
    setup,
    async (session) => {
      for (const step of steps.slice(0, at)) await session.perform(step);
      applied = await session.perform(injection, before ? undefined : site);
      const resume = site.placement === 'replace' && applied ? at + 1 : at;
      for (const [index, step] of steps.slice(resume).entries()) {
        const intended = applied && before && index === 0;
        const accepted = await session.perform(
          step,
          intended ? site : undefined
        );
        if (intended) worked = accepted;
      }
    },
    limits
  );
  applied ??= outcome.scenario.steps[at] === injection;
  return {
    outcome,
    applied,
    fired:
      applied &&
      worked &&
      hit(outcome, before ? at + 1 : at, injection, site.phase),
  };
}

type Candidate = {
  readonly scenario: Scenario;
  readonly change: Change;
  readonly first?: Change;
  readonly race?: SchedulePick;
  readonly deadline?: DeadlineChange;
  readonly during?: DeadlineChange;
};

function retained(
  outcome: ScenarioOutcome,
  scenario: Scenario,
  first: Change,
  next?: Change
): boolean {
  if (first.kind === 'delivery') return delivered(outcome, scenario, first);
  const deferred = (first.site.placement ?? 'before') === 'before';
  const effect = first.at + Number(deferred);
  const inserted =
    next?.kind === 'action' &&
    next.site.placement !== 'replace' &&
    next.at <= effect;
  const at = effect + Number(inserted);
  if (outcome.scenario.steps[at] !== scenario.steps[effect]) return false;
  return hit(
    outcome,
    at,
    {
      action: first.group,
      args: first.site.args,
    },
    first.site.phase
  );
}

function* reorderings(
  base: ScenarioOutcome,
  first: Change
): Generator<SchedulePick> {
  const start =
    first.kind === 'delivery'
      ? base.decisions.sent[first.message]?.nextChoice
      : base.timeline[first.at]?.choices.from;
  if (start !== undefined) yield* scheduleChanges(base, start);
}

function reschedule(base: Scenario, pick: SchedulePick): Scenario {
  const saved = base.decisions?.schedule;
  const others = (saved?.picks ?? []).filter((p) => p.at !== pick.at);
  const picks = [...others, pick].sort((a, b) => a.at - b.at);
  return {
    ...base,
    decisions: {
      ...base.decisions,
      schedule: { rest: saved?.rest ?? 'first', picks },
    },
  };
}

async function attempt(
  search: FaultSearch,
  { scenario: base, change, race, deadline }: Candidate
): Promise<FaultAttempt> {
  if (deadline || race) {
    const scenario = deadline
      ? atDeadline(base, deadline)
      : reschedule(base, present(race, 'schedule change'));
    const outcome = await replayScenario(
      search.target,
      scenario,
      search.limits
    );
    const applied = race
      ? outcome.decisions.schedule[race.at]?.index === race.index
      : reachedDeadline(outcome, present(deadline, 'deadline change'));
    return {
      outcome,
      applied,
      fired: applied && retained(outcome, base, change),
    };
  }
  if (change.kind === 'action') return tryAction(search, base, change);
  const scenario = changeDelivery(base, change.pick);
  const outcome = await replayScenario(search.target, scenario, search.limits);
  const fired = delivered(outcome, base, change);
  return { outcome, applied: fired, fired };
}

function retainedPair(
  { first, scenario, change, during }: Candidate,
  outcome: ScenarioOutcome
): boolean {
  if (!first) return true;
  if (!retained(outcome, scenario, first, change)) return false;
  if (!during) return true;
  const at = during.at + Number(change.kind === 'action');
  return (
    outcome.scenario.steps[at] === scenario.steps[during.at] &&
    reachedDeadline(outcome, { ...during, at })
  );
}

function* duringWait(search: FaultSearch, base: ScenarioOutcome, at: number) {
  const entry = present(base.timeline[at], 'observed wait');
  for (const change of placements({
    ...search,
    base: { ...base, timeline: [entry] },
  })) {
    if (
      change.kind === 'delivery' ||
      (change.site.placement ?? 'before') === 'before'
    )
      yield change;
  }
}

function later(first: Change, next: Change): boolean {
  if (first.kind === 'delivery' && next.kind === 'delivery')
    return next.message > first.message;
  return next.at > first.at;
}

function followUpLanes(capacity: number) {
  const lane = () => ({
    branches: rankedBranches<Candidate>(capacity),
    used: 0,
  });
  const paired = lane();
  const races = lane();
  const timed = lane();
  const interruptions = lane();
  const lanes = [paired, races, timed, interruptions];
  return {
    paired: paired.branches,
    races: races.branches,
    timed: timed.branches,
    timedPairs: interruptions.branches,
    next() {
      const selected = lanes
        .filter((row) => row.branches.pending())
        .sort((a, b) => a.used - b.used)[0];
      if (!selected) return;
      selected.used++;
      return selected.branches.next();
    },
    reserved: () =>
      lanes.filter((row) => !row.used && row.branches.pending()).length,
    summary: () => ({
      paired: paired.used + interruptions.used,
      timedPairs: interruptions.used,
      raced: races.used,
      timed: timed.used,
    }),
  };
}

function followUps(search: FaultSearch, register: (change: Change) => void) {
  const withPairs = search.pairs || search.second !== undefined;
  const second = search.second
    ? { ...search, only: search.second.only, phase: search.second.phase }
    : search;
  const { paired, races, timed, timedPairs, ...lanes } = followUpLanes(
    search.maxReplays
  );
  function extend(base: ScenarioOutcome, first: Change) {
    const { scenario } = base;
    if (search.races) {
      let rank = 0;
      for (const race of reorderings(base, first)) {
        register(first);
        races.add({ scenario, change: first, race }, rank++);
      }
    }
    if (search.deadlines) {
      const deferred =
        first.kind === 'action' &&
        (first.site.placement ?? 'before') === 'before';
      const from = first.at + 1 + Number(deferred);
      let rank = 0;
      for (const deadline of deadlineChanges(search.target, base, from)) {
        register(first);
        timed.add({ scenario, change: first, deadline }, rank++);
      }
    }
    if (!withPairs) return;
    let rank = 0;
    for (const change of placements({ ...second, base })) {
      if (!later(first, change)) continue;
      register(change);
      paired.add({ scenario, change, first }, rank++);
    }
  }
  return {
    extend,
    interrupt(base: ScenarioOutcome, first: Change, during: DeadlineChange) {
      if (!withPairs) return;
      let rank = 0;
      for (const change of duringWait(second, base, during.at)) {
        register(change);
        timedPairs.add(
          { scenario: base.scenario, change, first, during },
          rank++
        );
      }
    },
    ...lanes,
  };
}

function injection(change: Change) {
  return change.kind === 'delivery'
    ? { action: 'network' }
    : { action: change.group, phase: change.site.phase };
}

function nextCandidate(
  search: FaultSearch,
  register: (change: Change) => void,
  follow: ReturnType<typeof followUps>
) {
  const singles = placements(search);
  for (const change of singles) register(change);
  if (singles.length > search.maxReplays) singles.length = search.maxReplays;
  let index = 0;
  return (turn: number): Candidate | undefined => {
    if (
      index === singles.length ||
      turn % 3 === 2 ||
      search.maxReplays - turn <= follow.reserved()
    ) {
      const followUp = follow.next();
      if (followUp) return followUp;
    }
    const change = singles[index++];
    return change && { scenario: search.base.scenario, change };
  };
}

function faultQueue(search: FaultSearch) {
  const counters = injectionCounters(
    search.target.invariants.flatMap((rule) =>
      rule.trust === 'proven' && rule.timing === 'settled' ? [rule.id] : []
    )
  );
  const { tally, byFault, byPhase } = counters;
  const register = (change: Change) => counters.register(injection(change));
  let confirmedPairs = 0;
  let confirmedTimedPairs = 0;
  let confirmedRaces = 0;
  let confirmedDeadlines = 0;

  const follow = followUps(search, register);
  const next = nextCandidate(search, register, follow);
  function count(
    { first, change, race, deadline, during }: Candidate,
    attempted: FaultAttempt
  ) {
    counters.record(injection(change), attempted);
    const { outcome, fired } = attempted;
    if (!fired) return;
    if (during) confirmedTimedPairs++;
    if (deadline) {
      confirmedDeadlines++;
      if (!outcome.failure) follow.interrupt(outcome, change, deadline);
    } else if (race) confirmedRaces++;
    else if (first) confirmedPairs++;
    else if (!outcome.failure) follow.extend(outcome, change);
  }
  return {
    next,
    count,
    report: () => ({
      ...tally,
      ...follow.summary(),
      confirmedPairs,
      confirmedTimedPairs,
      confirmedDeadlines,
      confirmedRaces,
      byFault: Object.fromEntries(byFault),
      byPhase: [...byPhase.values()],
      complete: tally.candidates > 0 && tally.explored === tally.candidates,
    }),
  };
}

export async function exploreFaults(search: FaultSearch): Promise<FaultReport> {
  const queue = faultQueue(search);
  const failures = new Map<string, ScenarioOutcome>();
  for (let i = 0; i < search.maxReplays; i++) {
    if (search.expired()) break;
    const candidate = queue.next(i);
    if (candidate === undefined) break;
    const attemptResult = await attempt(search, candidate);
    const result =
      attemptResult.fired && !retainedPair(candidate, attemptResult.outcome)
        ? { ...attemptResult, fired: false }
        : attemptResult;
    queue.count(candidate, result);
    const { outcome } = result;
    if (result.applied) search.observe?.(outcome);
    const key = outcome.failure?.fingerprint;
    if (key !== undefined && !failures.has(key)) failures.set(key, outcome);
  }
  return { ...queue.report(), failures: [...failures.values()] };
}
