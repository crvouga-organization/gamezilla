import { present } from '@platform/assert-shared/present';
import type { SchedulePick } from '@platform/test-runtime-shared/decisions';
import type { FaultSite } from '@platform/test-runtime-shared/fault-sites';
import { canonicalJsonStringify } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import {
  changeDelivery,
  type DeliveryChange,
  delivered,
  deliveryChanges,
} from './network-exploration';
import { type ScenarioOutcome, scheduleChanges } from './outcome';
import { replayScenario } from './replay';
import type { Scenario, ScenarioStep } from './scenario';
import type { ExecutionLimits, ScenarioTarget } from './target';

type ActionChange = {
  readonly kind: 'action';
  readonly group: string;
  readonly at: number;
  readonly site: FaultSite;
};

type Change = ActionChange | DeliveryChange;

export type FaultSearch = {
  readonly target: ScenarioTarget;
  readonly base: ScenarioOutcome;
  readonly maxReplays: number;
  readonly pairs?: boolean;
  readonly races?: boolean;
  readonly only?: string | undefined;
  readonly expired: () => boolean;
  readonly limits: ExecutionLimits | null;
  readonly observe?: (outcome: ScenarioOutcome) => void;
};

export type FaultCounts = {
  candidates: number;
  explored: number;
  skipped: number;
  fired: number;
  unconfirmed: number;
};

export function faultCounts(): FaultCounts {
  return { candidates: 0, explored: 0, skipped: 0, fired: 0, unconfirmed: 0 };
}

export type FaultReport = Readonly<FaultCounts> & {
  readonly paired: number;
  readonly raced: number;
  readonly confirmedRaces: number;
  readonly confirmedPairs: number;
  readonly byFault: Readonly<Record<string, Readonly<FaultCounts>>>;
  readonly complete: boolean;
  readonly failures: readonly ScenarioOutcome[];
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
    for (const [at, entry] of base.timeline.entries()) {
      const sites = entry.sites?.[name];
      if (sites !== undefined)
        addSites(changes, target, { group: name, index: at, sites });
    }
  }
  return changes;
}

function placements({ target, base, only }: FaultSearch): Change[] {
  if (base.failure !== null || base.scenario.fidelity !== 'in-process')
    return [];
  const rng = createRng(base.scenario.seed).fork('fault placements');
  const all = [
    ...actionChanges(target, base, only),
    ...(only === undefined || only === 'network'
      ? deliveryChanges(target, base)
      : []),
  ];
  const groups = Map.groupBy(all, (change) => change.group);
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

type Attempt = {
  readonly outcome: ScenarioOutcome;
  readonly applied: boolean;
  readonly fired: boolean;
};

function hit(
  outcome: ScenarioOutcome,
  at: number,
  step: ScenarioStep
): boolean {
  const key = canonicalJsonStringify([...step.args]);
  return (
    outcome.timeline[at]?.sites?.[step.action]?.some(
      (site) => site.fired && canonicalJsonStringify([...site.args]) === key
    ) ?? false
  );
}

async function tryAction(
  { target, limits }: FaultSearch,
  scenario: Scenario,
  { group: action, at, site }: ActionChange
): Promise<Attempt> {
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
    fired: applied && worked && hit(outcome, before ? at + 1 : at, injection),
  };
}

type Candidate = {
  readonly scenario: Scenario;
  readonly change: Change;
  readonly first?: Change;
  readonly race?: SchedulePick;
};

function retained(
  outcome: ScenarioOutcome,
  scenario: Scenario,
  first: Change,
  next?: Change
): boolean {
  if (first.kind === 'delivery')
    return delivered(outcome, first.pick, first.message);
  const deferred = (first.site.placement ?? 'before') === 'before';
  const effect = first.at + Number(deferred);
  const inserted =
    next?.kind === 'action' &&
    next.site.placement !== 'replace' &&
    next.at <= effect;
  const at = effect + Number(inserted);
  if (outcome.scenario.steps[at] !== scenario.steps[effect]) return false;
  return hit(outcome, at, {
    action: first.group,
    args: first.site.args,
  });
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
  { scenario: base, change, race }: Candidate
): Promise<Attempt> {
  if (race) {
    const scenario = reschedule(base, race);
    const outcome = await replayScenario(
      search.target,
      scenario,
      search.limits
    );
    const applied = outcome.decisions.schedule[race.at]?.index === race.index;
    return {
      outcome,
      applied,
      fired: applied && retained(outcome, base, change),
    };
  }
  if (change.kind === 'action') return tryAction(search, base, change);
  const scenario = changeDelivery(base, change.pick);
  const outcome = await replayScenario(search.target, scenario, search.limits);
  const fired = delivered(outcome, change.pick, change.message);
  return { outcome, applied: fired, fired };
}

function nameOf(change: Change): string {
  return change.kind === 'action' ? change.group : 'network';
}

function countAttempt(counts: FaultCounts, result: Attempt): void {
  counts.explored++;
  if (!result.applied) counts.skipped++;
  else if (result.fired) counts.fired++;
  else counts.unconfirmed++;
}

function later(first: Change, next: Change): boolean {
  if (first.kind === 'delivery' && next.kind === 'delivery')
    return next.message > first.message;
  return next.at > first.at;
}

export function rankedBranches<T>(capacity: number) {
  const rows: T[][] = [];
  let size = 0;
  return {
    pending: () => size > 0,
    add(candidate: T, rank: number) {
      if (rank >= capacity) return;
      if (size === capacity) {
        if (rank >= rows.length - 1) return;
        const last = present(rows.at(-1), 'last branch');
        last.pop();
        if (!last.length) rows.pop();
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

function followUps(search: FaultSearch, register: (change: Change) => void) {
  const paired = rankedBranches<Candidate>(search.maxReplays);
  const races = rankedBranches<Candidate>(search.maxReplays);
  let pairs = 0;
  let raced = 0;
  function extend(base: ScenarioOutcome, first: Change) {
    const { scenario } = base;
    if (search.races) {
      let rank = 0;
      for (const race of reorderings(base, first)) {
        register(first);
        races.add({ scenario, change: first, race }, rank++);
      }
    }
    if (!search.pairs) return;
    let rank = 0;
    for (const change of placements({ ...search, base })) {
      if (!later(first, change)) continue;
      register(change);
      paired.add({ scenario, change, first }, rank++);
    }
  }
  function next() {
    const branch =
      pairs <= raced
        ? (paired.next() ?? races.next())
        : (races.next() ?? paired.next());
    if (branch?.race) raced++;
    else if (branch) pairs++;
    return branch;
  }
  return {
    extend,
    next,
    reserved: () =>
      Number(pairs === 0 && paired.pending()) +
      Number(raced === 0 && races.pending()),
    summary: () => ({ paired: pairs, raced }),
  };
}

function faultQueue(search: FaultSearch) {
  const tally = faultCounts();
  const byFault = new Map<string, FaultCounts>();
  const single: Candidate[] = [];

  let singles = 0;
  let confirmedPairs = 0;
  let confirmedRaces = 0;

  function register(change: Change) {
    const key = nameOf(change);
    const counts = byFault.get(key) ?? faultCounts();
    counts.candidates++;
    byFault.set(key, counts);
    tally.candidates++;
  }
  for (const change of placements(search)) {
    register(change);
    if (single.length < search.maxReplays)
      single.push({ scenario: search.base.scenario, change });
  }
  const follow = followUps(search, register);
  function next() {
    const remaining = search.maxReplays - tally.explored;
    if (
      singles === single.length ||
      tally.explored % 3 === 2 ||
      remaining <= follow.reserved()
    ) {
      const followUp = follow.next();
      if (followUp) return followUp;
    }
    return single[singles++];
  }
  function count({ first, change, race }: Candidate, result: Attempt) {
    countAttempt(tally, result);
    countAttempt(present(byFault.get(nameOf(change)), 'fault counter'), result);
    if (!result.fired) return;
    if (race) confirmedRaces++;
    else if (first) confirmedPairs++;
    else if (!result.outcome.failure) follow.extend(result.outcome, change);
  }
  return {
    next,
    count,
    report: () => ({
      ...tally,
      ...follow.summary(),
      confirmedPairs,
      confirmedRaces,
      byFault: Object.fromEntries(byFault),
      complete: tally.candidates > 0 && tally.explored === tally.candidates,
    }),
  };
}

export async function exploreFaults(search: FaultSearch): Promise<FaultReport> {
  const queue = faultQueue(search);
  const failures = new Map<string, ScenarioOutcome>();
  for (let i = 0; i < search.maxReplays; i++) {
    if (search.expired()) break;
    const candidate = queue.next();
    if (candidate === undefined) break;
    const attemptResult = await attempt(search, candidate);
    const { first, change } = candidate;
    const result =
      first &&
      attemptResult.fired &&
      !retained(attemptResult.outcome, candidate.scenario, first, change)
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
