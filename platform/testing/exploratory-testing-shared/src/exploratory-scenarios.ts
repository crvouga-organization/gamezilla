import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  ELAPSE,
  TOGETHER,
} from '@platform/deterministic-scenario-shared/system-definition';
import type {
  ElapseRange,
  ExecutionLimits,
  ScenarioSession,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { FAULT_LEVELS } from '@platform/deterministic-scenario-shared/taxonomy';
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

export function exploratoryScenarios(
  target: ScenarioTarget,
  plan: ExplorationPlan,
  limits: ExecutionLimits | null
): Arbitrary<ExploratoryScenario> {
  if (target.actions.length === 0) return generatedInputs(target, limits);
  const { base } = plan;
  const kept = base?.steps ?? [];
  return fc
    .record({
      seed: base === null ? SEEDS : fc.constant(base.seed),
      input: base === null ? target.inputs : fc.constant(base.input),
      network:
        base === null ? networksFor(target, plan) : fc.constant(base.network),
      prefix: fc.nat({ max: kept.length }),
      commands: fc.commands<Walk, Walk, true>([commandMix(target, plan)], {
        maxCommands: plan.maxSteps,
        size: 'max',
      }),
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
            decisions:
              plan.schedule === 'first'
                ? { schedule: { rest: 'first', picks: [] } }
                : null,
          },
          async (session) => {
            for (const step of kept.slice(0, prefix))
              await session.perform(step);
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
