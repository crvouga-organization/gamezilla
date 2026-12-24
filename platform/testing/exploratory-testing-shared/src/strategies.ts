import { performedFeature } from '@platform/deterministic-scenario-shared/features';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { FaultLevel } from '@platform/deterministic-scenario-shared/taxonomy';
import { FAULT_LEVELS } from '@platform/deterministic-scenario-shared/taxonomy';
import type { Rng } from '@platform/test-runtime-shared/rng';

export const EXPLORATION_STRATEGIES = [
  'baseline',
  'broad',
  'stateful',
  'boundary',
  'rare',
  'faults',
  'races',
  'marathon',
  'sprint',
  'mutation',
  'systematic',
] as const;
export type ExplorationStrategy = (typeof EXPLORATION_STRATEGIES)[number];

export type ExplorationPlan = {
  readonly strategy: ExplorationStrategy;
  readonly maxSteps: number;
  readonly guided: number;
  readonly together: number;
  readonly weights: Readonly<Record<string, number>>;
  readonly faults: FaultLevel;
  readonly schedule: 'seeded' | 'first';
  readonly boundary: boolean;
  readonly base: Scenario | null;
};

export type ExplorationInputs = {
  readonly target: ScenarioTarget;
  readonly rng: Rng;
  readonly seen: ReadonlyMap<string, number>;
  readonly corpus: readonly Scenario[];
};

type Shape = Omit<
  ExplorationPlan,
  'strategy' | 'maxSteps' | 'weights' | 'base'
> & {
  readonly length: number;
  readonly muted: number;
};

const SHAPES: Readonly<Record<ExplorationStrategy, Shape>> = {
  baseline: {
    length: 1,
    muted: 0,
    guided: 0.8,
    together: 0,
    faults: 'none',
    schedule: 'first',
    boundary: false,
  },
  broad: {
    length: 1,
    muted: 0.3,
    guided: 0.4,
    together: 0.1,
    faults: 'ordinary',
    schedule: 'seeded',
    boundary: false,
  },
  stateful: {
    length: 1,
    muted: 0,
    guided: 1,
    together: 0.1,
    faults: 'ordinary',
    schedule: 'seeded',
    boundary: false,
  },
  boundary: {
    length: 0.5,
    muted: 0.2,
    guided: 0.6,
    together: 0,
    faults: 'none',
    schedule: 'seeded',
    boundary: true,
  },
  rare: {
    length: 1,
    muted: 0,
    guided: 0.3,
    together: 0.1,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
  },
  faults: {
    length: 1,
    muted: 0.3,
    guided: 0.6,
    together: 0.1,
    faults: 'extreme',
    schedule: 'seeded',
    boundary: false,
  },
  races: {
    length: 0.6,
    muted: 0.3,
    guided: 0.4,
    together: 0.6,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
  },
  marathon: {
    length: 5,
    muted: 0.1,
    guided: 0.9,
    together: 0.1,
    faults: 'ordinary',
    schedule: 'seeded',
    boundary: false,
  },
  sprint: {
    length: 0.3,
    muted: 0.2,
    guided: 0.7,
    together: 0.2,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
  },
  mutation: {
    length: 0.6,
    muted: 0,
    guided: 0.6,
    together: 0.2,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
  },
  systematic: {
    length: 0.3,
    muted: 0,
    guided: 1,
    together: 0.5,
    faults: 'none',
    schedule: 'first',
    boundary: false,
  },
};

export function allowsFault(level: FaultLevel, needed: FaultLevel): boolean {
  return FAULT_LEVELS.indexOf(needed) <= FAULT_LEVELS.indexOf(level);
}

function actionWeights(
  strategy: ExplorationStrategy,
  shape: Shape,
  { target, rng, seen }: ExplorationInputs
): Readonly<Record<string, number>> {
  const allowed = target.actions.filter(
    ({ fault }) => fault === null || allowsFault(shape.faults, fault.level)
  );
  const heard = allowed.filter(() => rng.next() >= shape.muted);
  const usable = new Set(
    (heard.length === 0 ? allowed : heard).map(({ name }) => name)
  );
  return Object.fromEntries(
    target.actions.map(({ name }) => {
      const rarity =
        strategy === 'rare'
          ? 100 / (10 + (seen.get(performedFeature(name)) ?? 0))
          : 1;
      return [name, usable.has(name) ? Math.max(1, Math.round(rarity)) : 0];
    })
  );
}

function corpusCase({ rng, corpus }: ExplorationInputs): Scenario | null {
  return corpus[Math.floor(rng.next() * corpus.length)] ?? null;
}

export function planExploration(
  strategy: ExplorationStrategy,
  inputs: ExplorationInputs
): ExplorationPlan {
  const { length, muted: _muted, ...shape } = SHAPES[strategy];
  return {
    strategy,
    ...shape,
    maxSteps: Math.max(1, Math.round(inputs.target.maxSteps * length)),
    weights: actionWeights(strategy, SHAPES[strategy], inputs),
    base: strategy === 'mutation' ? corpusCase(inputs) : null,
  };
}
