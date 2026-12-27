import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  ELAPSE,
  TOGETHER,
} from '@platform/deterministic-scenario-shared/system-definition';
import type {
  ActionSpec,
  ElapseRange,
  ExecutionLimits,
  ScenarioSession,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { FAULT_LEVELS } from '@platform/deterministic-scenario-shared/taxonomy';
import type { DecisionPlan } from '@platform/test-runtime-shared/decisions';
import type { NetworkFaults } from '@platform/test-runtime-shared/network-state';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Arbitrary, AsyncCommand } from 'fast-check';
import fc from 'fast-check';

import type { ExplorationPlan } from './strategies';
import { allowsFault } from './strategies';

export type ExploratoryScenario = {
  readonly execute: () => Promise<ScenarioOutcome>;
  readonly toString: () => string;
};

type Intent = {
  readonly names: readonly string[];
  readonly draw: number;
  readonly boundary: boolean;
};

type Walk = {
  readonly session: ScenarioSession;
  readonly chosen: { step: ScenarioStep | null };
};
type WalkCommand = AsyncCommand<Walk, Walk, true>;

const DRAWS = fc.nat({ max: 0x7fffffff });
const SEEDS = fc.noShrink(fc.integer({ min: 1, max: 0x7fffffff }));
const EXTREME_SHARE = 0.3;
const COMMAND_SHARES = 100;
const ELAPSE_SCALE = 1_000;

function extremes(rng: Rng): Rng {
  return {
    next: () => {
      const roll = rng.next();
      if (roll < EXTREME_SHARE) return 0;
      if (roll > 1 - EXTREME_SHARE) return 1 - Number.EPSILON;
      return rng.next();
    },
    fork: rng.fork,
  };
}

function proposal(
  session: ScenarioSession,
  { names, draw, boundary }: Intent
): Promise<ScenarioStep | null> {
  const rng = createRng(draw);
  return session.propose(names, {
    next: rng.next,
    fork: (name) =>
      boundary && name.startsWith('args:')
        ? extremes(rng.fork(name))
        : rng.fork(name),
  });
}

function walkCommand(
  label: string,
  propose: (session: ScenarioSession) => Promise<ScenarioStep | null>
): WalkCommand {
  return {
    async check(walk) {
      const step = await propose(walk.session);
      walk.chosen.step = step;
      if (step === null) walk.session.skip();
      return step !== null;
    },
    async run(walk) {
      const { step } = walk.chosen;
      walk.chosen.step = null;
      if (step !== null) await walk.session.perform(step);
    },
    toString: () => label,
  };
}

function actionCommands(
  names: readonly string[],
  boundary: boolean
): Arbitrary<WalkCommand> {
  const label = names.length === 1 ? (names[0] ?? '') : 'any';
  return DRAWS.map((draw) =>
    walkCommand(`${label}#${String(draw)}`, (session) =>
      proposal(session, { names, draw, boundary })
    )
  );
}

function elapseCommands({ minMs, maxMs }: ElapseRange): Arbitrary<WalkCommand> {
  const shortest = Math.max(1, minMs);
  const growth = Math.log(Math.max(shortest, maxMs)) - Math.log(shortest);
  return fc.nat({ max: ELAPSE_SCALE }).map((notch) => {
    const ms = Math.round(shortest * Math.exp((growth * notch) / ELAPSE_SCALE));
    return walkCommand(`${ELAPSE}(${String(ms)})`, async () => ({
      action: ELAPSE,
      args: [ms],
    }));
  });
}

function togetherCommands(names: readonly string[]): Arbitrary<WalkCommand> {
  return fc
    .array(DRAWS, { minLength: 2, maxLength: 4, size: 'max' })
    .map((draws) =>
      walkCommand(`${TOGETHER}#${draws.join(',')}`, async (session) => {
        const branches: ScenarioStep[] = [];
        for (const draw of draws) {
          const step = await proposal(session, {
            names,
            draw,
            boundary: false,
          });
          if (step !== null) branches.push(step);
        }
        return branches.length < 2
          ? null
          : {
              action: TOGETHER,
              args: [
                branches.map(({ action, args }) => ({
                  action,
                  args: [...args],
                })),
              ],
            };
      })
    );
}

function commandMix(
  target: ScenarioTarget,
  plan: ExplorationPlan
): Arbitrary<WalkCommand> {
  const weightOf = (name: string): number => plan.weights[name] ?? 1;
  const usable = target.actions.filter(({ name }) => weightOf(name) > 0);
  const names = usable.map(({ name }) => name);
  const overlapping = usable.flatMap(({ name, overlaps }) =>
    overlaps ? [name] : []
  );
  const mix = [];
  if (names.length > 0) {
    const guided = Math.round(plan.guided * COMMAND_SHARES);
    const single = names.map((name) => ({
      weight: weightOf(name),
      arbitrary: actionCommands([name], plan.boundary),
    }));
    mix.push(
      { weight: guided, arbitrary: actionCommands(names, plan.boundary) },
      { weight: COMMAND_SHARES - guided, arbitrary: fc.oneof(...single) }
    );
  }
  if (overlapping.length > 0)
    mix.push({
      weight: Math.round(plan.together * COMMAND_SHARES),
      arbitrary: togetherCommands(overlapping),
    });
  if (target.elapse !== null)
    mix.push({
      weight: Math.round(COMMAND_SHARES / 8),
      arbitrary: elapseCommands(target.elapse),
    });
  return fc.oneof(...mix);
}

function networksFor(
  target: ScenarioTarget,
  plan: ExplorationPlan
): Arbitrary<NetworkFaults | null> {
  const allowed = FAULT_LEVELS.filter((level) =>
    allowsFault(plan.faults, level)
  ).flatMap((level) => target.networks[level] ?? []);
  return allowed.length === 0
    ? fc.constant(null)
    : fc.oneof(fc.constant(null), fc.constantFrom(...allowed));
}

function generatedInputs(
  target: ScenarioTarget,
  limits: ExecutionLimits | null
): Arbitrary<ExploratoryScenario> {
  return target.inputs.map((input) => ({
    toString: () => JSON.stringify(input),
    execute: () =>
      target.play(
        {
          fidelity: 'in-process',
          seed: 0,
          input,
          network: null,
          decisions: null,
        },
        async () => undefined,
        limits
      ),
  }));
}

function leastTried(
  names: readonly string[],
  count: (name: string) => number
): readonly string[] {
  const least = Math.min(...names.map(count));
  return names.filter((name) => count(name) === least);
}

async function propose(
  session: ScenarioSession,
  names: readonly string[],
  preferred: readonly string[],
  draw: number
): Promise<ScenarioStep | null> {
  const rng = createRng(draw);
  const step = await session.propose(preferred, rng);
  return step === null && preferred.length < names.length
    ? session.propose(names, rng)
    : step;
}

async function walkFaults(
  session: ScenarioSession,
  actions: readonly ActionSpec[],
  draws: readonly number[],
  seen: ReadonlyMap<string, number>
): Promise<void> {
  const faults = actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name);
  const work = actions
    .filter(({ fault }) => fault === null)
    .map(({ name }) => name);
  const used = new Map<string, number>();
  let last: string | null = null;
  for (const [index, draw] of draws.entries()) {
    let step: ScenarioStep | null = null;
    const inject = (draws.length - index) % 3 === 2;
    if (inject && faults.length > 0) {
      const fresh = leastTried(faults, (name) => used.get(name) ?? 0);
      const preferred = leastTried(
        fresh,
        (name) => seen.get(`act:${name}`) ?? 0
      );
      step = await propose(session, faults, preferred, draw);
    }
    if (step !== null) {
      used.set(step.action, (used.get(step.action) ?? 0) + 1);
      last = step.action;
    } else {
      const preferred =
        last === null
          ? work
          : leastTried(work, (name) => seen.get(`pair:${last}>${name}`) ?? 0);
      step = await propose(session, work, preferred, draw);
      last = null;
    }
    if (step === null) session.skip();
    else await session.perform(step);
  }
}

function sequences(
  target: ScenarioTarget,
  plan: ExplorationPlan,
  usable: readonly ActionSpec[],
  seen: ReadonlyMap<string, number>
) {
  const command = commandMix(target, plan);
  if (plan.regression)
    return fc.array(command, {
      minLength: 1,
      maxLength: plan.maxSteps,
      size: 'max',
    });
  const mixed = fc.commands<Walk, Walk, true>([command], {
    maxCommands: plan.maxSteps,
    size: 'max',
  });
  const faults = usable.filter(({ fault }) => fault !== null);
  if (
    plan.strategy !== 'faults' ||
    plan.maxSteps < 2 ||
    faults.length === 0 ||
    faults.length === usable.length
  )
    return mixed;
  const directed = fc
    .array(DRAWS, {
      minLength: 2,
      maxLength: plan.maxSteps,
      size: 'max',
    })
    .map((draws) => ({ draws, toString: () => draws.join(',') }));
  if (!faults.every(({ name }) => seen.has(`act:${name}`))) return directed;
  return fc.oneof(
    { weight: 3, arbitrary: directed },
    { weight: 1, arbitrary: mixed }
  );
}

function startingDecisions(
  plan: ExplorationPlan,
  prefix: number
): DecisionPlan | null {
  if (prefix > 0 && plan.base?.decisions) return plan.base.decisions;
  return plan.schedule === 'first'
    ? { schedule: { rest: 'first', picks: [] } }
    : null;
}

function branchPoint(plan: ExplorationPlan, length: number): Arbitrary<number> {
  const anywhere = fc.nat({ max: length });
  if (!plan.regression || length === 0) return anywhere;
  return fc.oneof(anywhere, fc.constant(length - 1), fc.constant(length));
}

export function exploratoryScenarios(
  target: ScenarioTarget,
  plan: ExplorationPlan,
  limits: ExecutionLimits | null,
  seen: ReadonlyMap<string, number> = new Map()
): Arbitrary<ExploratoryScenario> {
  if (target.actions.length === 0) return generatedInputs(target, limits);
  const { base } = plan;
  const usable = target.actions.filter(
    ({ name }) => (plan.weights[name] ?? 1) > 0
  );
  const kept = base?.steps ?? [];
  return fc
    .record({
      seed: base === null ? SEEDS : fc.constant(base.seed),
      input: base === null ? target.inputs : fc.constant(base.input),
      network:
        base === null ? networksFor(target, plan) : fc.constant(base.network),
      prefix: branchPoint(plan, kept.length),
      commands: sequences(target, plan, usable, seen),
    })
    .map(({ seed, input, network, prefix, commands }) => ({
      toString: () =>
        `${plan.strategy} seed ${String(seed)}: ${String(commands)}`,
      execute: () =>
        target.play(
          {
            fidelity: 'in-process',
            seed,
            input,
            network,
            decisions: startingDecisions(plan, prefix),
          },
          async (session) => {
            for (const step of kept.slice(0, prefix))
              if (!(await session.perform(step))) break;
            if (prefix > 0 && base?.decisions) session.resumeSampling();
            if ('draws' in commands)
              return walkFaults(session, usable, commands.draws, seen);
            const walk: Walk = { session, chosen: { step: null } };
            await fc.asyncModelRun(
              () => ({ model: walk, real: walk }),
              commands
            );
          },
          limits
        ),
    }));
}
