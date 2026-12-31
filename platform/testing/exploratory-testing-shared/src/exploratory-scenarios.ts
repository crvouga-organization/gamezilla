import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { momentOf } from '@platform/deterministic-scenario-shared/scenario';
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
import type { Moment } from '@platform/test-runtime-shared/runtime-types';
import type { Arbitrary, AsyncCommand } from 'fast-check';
import fc from 'fast-check';

import { momentsWithin } from './moments';
import type { ExplorationPlan } from './strategies';
import { allowsFault, timesTried, workThatMeets } from './strategies';

export type ExploratoryScenario = {
  readonly execute: () => Promise<ScenarioOutcome>;
  readonly toString: () => string;
};

type Intent = {
  readonly names: readonly string[];
  readonly draw: number;
  readonly boundary: boolean;
};

type Aim = {
  readonly work: readonly string[];
  readonly faults: ReadonlySet<string>;
  readonly armed: Set<string>;
  readonly seen: ReadonlyMap<string, number>;
};

type Walk = {
  readonly session: ScenarioSession;
  readonly chosen: { step: ScenarioStep | null };
  readonly aim: Aim;
  readonly unfollowed: Set<string>;
  readonly past: { last: string | null; steps: number };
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

function takeAim(
  actions: readonly ActionSpec[],
  seen: ReadonlyMap<string, number>
): Aim {
  const isFault = ({ fault }: ActionSpec): boolean => fault !== null;
  return {
    work: actions.filter((action) => !isFault(action)).map(({ name }) => name),
    faults: new Set(actions.filter(isFault).map(({ name }) => name)),
    armed: new Set(),
    seen,
  };
}

function towardsArmed(
  session: ScenarioSession,
  { work, armed, seen }: Aim
): readonly string[] {
  for (const fault of armed) if (!session.awaits(fault)) armed.delete(fault);
  return workThatMeets(armed, work, seen);
}

function startWalk(
  session: ScenarioSession,
  actions: readonly ActionSpec[],
  seen: ReadonlyMap<string, number>
): Walk {
  const isUnfollowed = (action: ActionSpec): boolean =>
    action.fault !== null && timesTried(action, actions, seen) === 0;
  return {
    session,
    chosen: { step: null },
    aim: takeAim(actions, seen),
    unfollowed: new Set(actions.filter(isUnfollowed).map(({ name }) => name)),
    past: { last: null, steps: 0 },
  };
}

async function workAfterFault(
  { session, aim, unfollowed, past }: Walk,
  draw: number
): Promise<ScenarioStep | null> {
  const meeting = draw % 2 === 0 ? towardsArmed(session, aim) : [];
  if (meeting.length > 0) {
    const step = await session.propose(meeting, createRng(draw));
    if (step !== null) return step;
  }
  if (past.last === null || !unfollowed.has(past.last)) return null;
  return session.propose(aim.work, createRng(draw));
}

async function go(
  { session, aim, unfollowed, past }: Walk,
  step: ScenarioStep
): Promise<void> {
  if (past.last !== null && aim.work.includes(step.action))
    unfollowed.delete(past.last);
  if (aim.faults.has(step.action)) aim.armed.add(step.action);
  past.last = step.action;
  past.steps += 1;
  await session.perform(step);
}

async function endWithWork(walk: Walk, maxSteps: number): Promise<void> {
  if (walk.past.steps >= maxSteps) return;
  const step = await workAfterFault(walk, walk.past.steps);
  if (step !== null) await go(walk, step);
}

function walkCommand(
  label: string,
  draw: number,
  propose: (session: ScenarioSession) => Promise<ScenarioStep | null>
): WalkCommand {
  return {
    async check(walk) {
      const step =
        (await workAfterFault(walk, draw)) ?? (await propose(walk.session));
      walk.chosen.step = step;
      if (step === null) walk.session.skip();
      return step !== null;
    },
    async run(walk) {
      const { step } = walk.chosen;
      walk.chosen.step = null;
      if (step !== null) await go(walk, step);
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
    walkCommand(`${label}#${String(draw)}`, draw, (session) =>
      proposal(session, { names, draw, boundary })
    )
  );
}

function elapseCommands({ minMs, maxMs }: ElapseRange): Arbitrary<WalkCommand> {
  const shortest = Math.max(1, minMs);
  const growth = Math.log(Math.max(shortest, maxMs)) - Math.log(shortest);
  return fc.nat({ max: ELAPSE_SCALE }).map((notch) => {
    const ms = Math.round(shortest * Math.exp((growth * notch) / ELAPSE_SCALE));
    return walkCommand(`${ELAPSE}(${String(ms)})`, notch, async () => ({
      action: ELAPSE,
      args: [ms],
    }));
  });
}

function togetherCommands(names: readonly string[]): Arbitrary<WalkCommand> {
  return fc
    .array(DRAWS, { minLength: 2, maxLength: 4, size: 'max' })
    .map((draws) =>
      walkCommand(
        `${TOGETHER}#${draws.join(',')}`,
        draws[0] ?? 0,
        async (session) => {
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
        }
      )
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

function momentsFor(
  { starts }: ScenarioTarget,
  { moments }: ExplorationPlan
): Arbitrary<Moment> {
  if (starts === null) return fc.constant({});
  const shares = Math.round(moments * COMMAND_SHARES);
  return fc.oneof(
    { weight: COMMAND_SHARES - shares, arbitrary: fc.constant({}) },
    { weight: shares, arbitrary: momentsWithin(starts) }
  );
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

type FaultWalk = {
  readonly session: ScenarioSession;
  readonly seen: ReadonlyMap<string, number>;
  readonly tried: ReadonlyMap<string, number>;
  readonly aim: Aim;
  readonly faults: readonly string[];
  readonly used: Map<string, number>;
};

async function proposeFault(
  { session, tried, faults, used }: FaultWalk,
  draw: number
): Promise<ScenarioStep | null> {
  if (faults.length === 0) return null;
  const fresh = leastTried(faults, (name) => used.get(name) ?? 0);
  const preferred = leastTried(fresh, (name) => tried.get(name) ?? 0);
  return propose(session, faults, preferred, draw);
}

function proposeWork(
  { session, seen, aim }: FaultWalk,
  last: string | null,
  draw: number
): Promise<ScenarioStep | null> {
  const mayMeet = last === null || draw % 2 === 0;
  const meeting = mayMeet ? towardsArmed(session, aim) : [];
  if (meeting.length > 0) return propose(session, aim.work, meeting, draw);
  const preferred =
    last === null
      ? aim.work
      : leastTried(aim.work, (name) => seen.get(`pair:${last}>${name}`) ?? 0);
  return propose(session, aim.work, preferred, draw);
}

async function walkFaults(
  session: ScenarioSession,
  actions: readonly ActionSpec[],
  draws: readonly number[],
  seen: ReadonlyMap<string, number>
): Promise<void> {
  const aim = takeAim(actions, seen);
  const walk: FaultWalk = {
    session,
    seen,
    tried: new Map(
      actions.map((action) => [action.name, timesTried(action, actions, seen)])
    ),
    aim,
    faults: [...aim.faults],
    used: new Map(),
  };
  let last: string | null = null;
  for (const [index, draw] of draws.entries()) {
    const inject = (draws.length - index) % 3 === 2;
    const fault = inject ? await proposeFault(walk, draw) : null;
    if (fault !== null) {
      walk.used.set(fault.action, (walk.used.get(fault.action) ?? 0) + 1);
      aim.armed.add(fault.action);
    }
    const step = fault ?? (await proposeWork(walk, last, draw));
    last = fault === null ? null : fault.action;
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
  if (!faults.every((fault) => timesTried(fault, usable, seen) > 0))
    return directed;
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
      moment:
        base === null ? momentsFor(target, plan) : fc.constant(momentOf(base)),
    })
    .map(({ seed, input, network, prefix, commands, moment }) => ({
      toString: () =>
        `${plan.strategy} seed ${String(seed)}: ${String(commands)}`,
      execute: () =>
        target.play(
          {
            fidelity: 'in-process',
            seed,
            input,
            ...moment,
            network,
            decisions: startingDecisions(plan, prefix),
          },
          async (session) => {
            for (const step of kept.slice(0, prefix))
              if (!(await session.perform(step))) break;
            if (prefix > 0 && base?.decisions) session.resumeSampling();
            if ('draws' in commands)
              return walkFaults(session, usable, commands.draws, seen);
            const walk = startWalk(session, target.actions, seen);
            await fc.asyncModelRun(
              () => ({ model: walk, real: walk }),
              commands
            );
            await endWithWork(walk, plan.maxSteps);
          },
          limits
        ),
    }));
}
