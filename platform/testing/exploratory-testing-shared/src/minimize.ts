import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type {
  Scenario,
  ScenarioStep,
} from '@platform/deterministic-scenario-shared/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { checkSeededProperty } from '@platform/property-shared/check-property';
import type { DecisionPlan } from '@platform/test-runtime-shared/decisions';
import {
  listBelow,
  scalarBelow,
} from '@platform/test-runtime-shared/fast-check';
import type { JsonLeaf, JsonValue } from '@platform/test-runtime-shared/json';
import {
  isShorterList,
  isSmallerScalar,
  jsonLeaves,
  withLeaves,
} from '@platform/test-runtime-shared/json';
import type { Arbitrary } from 'fast-check';
import fc from 'fast-check';
import { keepingSteps, withoutOverlap } from './step-removal';

export type MinimizeRequest = {
  readonly target: ScenarioTarget;
  readonly outcome: ScenarioOutcome;
  readonly maxReplays: number;
  readonly expired: () => boolean;
  readonly limits: ExecutionLimits | null;
};

export type Minimized = {
  readonly outcome: ScenarioOutcome;
  readonly replays: number;
  readonly exhausted: boolean;
};

type Search = {
  readonly request: MinimizeRequest;
  readonly fingerprint: string;
  best: ScenarioOutcome;
  replays: number;
  exhausted: boolean;
};

const CALM: DecisionPlan = {
  schedule: { rest: 'first', picks: [] },
  network: { rest: 'reliable', picks: [] },
};

async function stillFails(
  search: Search,
  candidate: Scenario
): Promise<boolean> {
  const { target, limits } = search.request;
  if (!candidate.steps.every(target.accepts)) return false;
  search.replays += 1;
  const outcome = await replayScenario(target, candidate, limits);
  if (outcome.failure?.fingerprint !== search.fingerprint) return false;
  search.best = outcome;
  return true;
}

function spent(search: Search): boolean {
  const { maxReplays, expired } = search.request;
  if (search.replays < maxReplays && !expired()) return false;
  search.exhausted = true;
  return true;
}

async function shrinkFrom<T>(
  search: Search,
  start: T,
  smaller: Arbitrary<T>,
  candidatesFor: (value: T) => readonly Scenario[]
): Promise<void> {
  if (spent(search)) return;
  const property = fc.asyncProperty(smaller, async (value: T) => {
    if (spent(search)) throw new fc.PreconditionFailure(true);
    if (await tryFirst(search, candidatesFor(value)))
      throw new Error('the failure is still there');
  });
  await checkSeededProperty(property, {
    examples: [[start]],
    numRuns: 1,
    seed: 1,
  });
}

async function tryFirst(
  search: Search,
  candidates: readonly Scenario[]
): Promise<boolean> {
  for (const candidate of candidates)
    if (!spent(search) && (await stillFails(search, candidate))) return true;
  return false;
}

function actorOf(step: ScenarioStep): string | null {
  const [first] = step.args;
  return typeof first === 'string' ? first : null;
}

export function actorsOf(steps: readonly ScenarioStep[]): readonly string[] {
  return [...new Set(steps.flatMap((step) => actorOf(step) ?? []))];
}

async function dropActors(search: Search): Promise<void> {
  const base = search.best;
  const { steps } = base.scenario;
  const actors = [...actorsOf(steps)];
  if (actors.length < 2) return;
  await shrinkFrom(search, actors, fc.subarray(actors), (kept) =>
    keepingSteps(
      base,
      steps.flatMap((step, at) => {
        const actor = actorOf(step);
        return actor === null || kept.includes(actor) ? [at] : [];
      })
    )
  );
}

async function dropSteps(search: Search): Promise<void> {
  const base = search.best;
  const all = base.scenario.steps.map((_step, at) => at);
  await shrinkFrom(search, all, fc.subarray(all), (kept) =>
    keepingSteps(base, kept)
  );
}

async function dropMoment(search: Search): Promise<void> {
  const { startsAt, zone, ...plain } = search.best.scenario;
  if (startsAt === undefined && zone === undefined) return;
  await tryFirst(search, [
    plain,
    ...(startsAt === undefined || zone === undefined
      ? []
      : [
          { ...plain, startsAt },
          { ...plain, zone },
        ]),
  ]);
}

async function calmDecisions(search: Search): Promise<void> {
  const { scenario } = search.best;
  await tryFirst(search, [
    { ...scenario, network: null, decisions: CALM },
    { ...scenario, decisions: CALM },
    { ...scenario, network: null },
  ]);
  const { decisions } = search.best.scenario;
  const schedule = [...(decisions?.schedule?.picks ?? [])];
  const network = [...(decisions?.network?.picks ?? [])];
  if (schedule.length + network.length === 0) return;
  const base = search.best.scenario;
  await shrinkFrom(
    search,
    { schedule, network },
    fc.record({
      schedule: fc.subarray(schedule),
      network: fc.subarray(network),
    }),
    (kept) => [
      {
        ...base,
        decisions: {
          schedule: { rest: 'first', picks: kept.schedule },
          network: { rest: 'reliable', picks: kept.network },
        },
      },
    ]
  );
}

function rebuilt(scenario: Scenario, leaves: readonly JsonLeaf[]): Scenario {
  const value = withLeaves(
    [scenario.input, scenario.steps.map(({ args }): JsonValue => [...args])],
    leaves
  );
  const [input = null, args = []] = Array.isArray(value) ? value : [];
  const lists = Array.isArray(args) ? args : [];
  return {
    ...scenario,
    input,
    steps: scenario.steps.map((step, at) => {
      const own = lists[at];
      return {
        action: step.action,
        args: Array.isArray(own) ? own : step.args,
      };
    }),
  };
}

async function shrinkValues(
  search: Search,
  wanted: (value: JsonValue) => boolean,
  below: (value: JsonValue) => Arbitrary<JsonValue>
): Promise<void> {
  const { scenario } = search.best;
  const root: JsonValue = [
    scenario.input,
    scenario.steps.map(({ args }): JsonValue => [...args]),
  ];
  const leaves = jsonLeaves(root, wanted).filter(({ path }) => path.length > 2);
  const inputs = jsonLeaves(root, wanted).filter(({ path }) => path[0] === 0);
  const all = [...inputs, ...leaves.filter(({ path }) => path[0] !== 0)];
  if (all.length === 0) return;
  await shrinkFrom(
    search,
    all.map(({ value }) => value),
    fc.tuple(...all.map(({ value }) => below(value))),
    (values) => [
      rebuilt(
        scenario,
        all.map(({ path }, at) => ({ path, value: values[at] ?? null }))
      ),
    ]
  );
}

function size(scenario: Scenario): number {
  return JSON.stringify(scenario).length;
}

export async function minimize(request: MinimizeRequest): Promise<Minimized> {
  const { failure } = request.outcome;
  if (failure === null) throw new Error('minimize needs a failing outcome');
  const search: Search = {
    request,
    fingerprint: failure.fingerprint,
    best: request.outcome,
    replays: 0,
    exhausted: false,
  };
  const passes = 3;
  for (let pass = 0; pass < passes; pass++) {
    const before = size(search.best.scenario);
    await dropMoment(search);
    await calmDecisions(search);
    await dropActors(search);
    await dropSteps(search);
    await tryFirst(search, withoutOverlap(search.best.scenario));
    await shrinkValues(search, isShorterList, listBelow);
    await shrinkValues(search, isSmallerScalar, scalarBelow);
    if (search.exhausted || size(search.best.scenario) >= before) break;
  }
  return {
    outcome: search.best,
    replays: search.replays,
    exhausted: search.exhausted,
  };
}
