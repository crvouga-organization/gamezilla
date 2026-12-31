import type { FaultSearch } from '@platform/deterministic-scenario-shared/fault-exploration';
import {
  meetsFeature,
  performedFeature,
} from '@platform/deterministic-scenario-shared/features';
import { deliveryChanges } from '@platform/deterministic-scenario-shared/network-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type {
  ActionSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import type { FaultLevel } from '@platform/deterministic-scenario-shared/taxonomy';
import { FAULT_LEVELS } from '@platform/deterministic-scenario-shared/taxonomy';
import { FAULT_PHASES } from '@platform/test-runtime-shared/fault-sites';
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
  readonly moments: number;
  readonly base: Scenario | null;
  readonly regression?: boolean;
};

export type ExplorationInputs = {
  readonly target: ScenarioTarget;
  readonly rng: Rng;
  readonly seen: ReadonlyMap<string, number>;
  readonly corpus: readonly Scenario[];
};

type Shape = Omit<
  ExplorationPlan,
  'strategy' | 'maxSteps' | 'weights' | 'base' | 'regression'
> & {
  readonly length: number;
  readonly muted: number;
};

const MOST_STARTS = 0.9;

const SHAPES: Readonly<Record<ExplorationStrategy, Shape>> = {
  baseline: {
    length: 1,
    muted: 0,
    guided: 0.8,
    together: 0,
    faults: 'none',
    schedule: 'first',
    boundary: false,
    moments: 0,
  },
  broad: {
    length: 1,
    muted: 0.3,
    guided: 0.4,
    together: 0.1,
    faults: 'ordinary',
    schedule: 'seeded',
    boundary: false,
    moments: MOST_STARTS,
  },
  stateful: {
    length: 1,
    muted: 0,
    guided: 1,
    together: 0.1,
    faults: 'ordinary',
    schedule: 'seeded',
    boundary: false,
    moments: MOST_STARTS,
  },
  boundary: {
    length: 0.5,
    muted: 0.2,
    guided: 0.6,
    together: 0,
    faults: 'none',
    schedule: 'seeded',
    boundary: true,
    moments: MOST_STARTS,
  },
  rare: {
    length: 1,
    muted: 0,
    guided: 0.3,
    together: 0.1,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
    moments: MOST_STARTS,
  },
  faults: {
    length: 1,
    muted: 0,
    guided: 0.6,
    together: 0.1,
    faults: 'extreme',
    schedule: 'seeded',
    boundary: false,
    moments: MOST_STARTS,
  },
  races: {
    length: 0.6,
    muted: 0.3,
    guided: 0.4,
    together: 0.6,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
    moments: MOST_STARTS,
  },
  marathon: {
    length: 5,
    muted: 0.1,
    guided: 0.9,
    together: 0.1,
    faults: 'ordinary',
    schedule: 'seeded',
    boundary: false,
    moments: MOST_STARTS,
  },
  sprint: {
    length: 0.3,
    muted: 0.2,
    guided: 0.7,
    together: 0.2,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
    moments: MOST_STARTS,
  },
  mutation: {
    length: 0.6,
    muted: 0,
    guided: 0.6,
    together: 0.2,
    faults: 'harsh',
    schedule: 'seeded',
    boundary: false,
    moments: 0,
  },
  systematic: {
    length: 0.3,
    muted: 0,
    guided: 1,
    together: 0.5,
    faults: 'none',
    schedule: 'first',
    boundary: false,
    moments: MOST_STARTS,
  },
};

export function allowsFault(level: FaultLevel, needed: FaultLevel): boolean {
  return FAULT_LEVELS.indexOf(needed) <= FAULT_LEVELS.indexOf(level);
}

export function timesTried(
  { name, fault }: ActionSpec,
  actions: readonly ActionSpec[],
  seen: ReadonlyMap<string, number>
): number {
  if (fault === null) return seen.get(performedFeature(name)) ?? 0;
  const followed = actions
    .filter((next) => next.fault === null)
    .reduce(
      (sum, next) => sum + (seen.get(`pair:${name}>${next.name}`) ?? 0),
      0
    );
  if (!seen.has(`watch:${name}`)) return followed;
  return Math.min(followed, seen.get(`fired:${name}`) ?? 0);
}

export function workThatMeets(
  faults: ReadonlySet<string>,
  work: readonly string[],
  seen: ReadonlyMap<string, number>
): readonly string[] {
  return work.filter((action) =>
    [...faults].some((fault) => seen.has(meetsFeature(action, fault)))
  );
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
    target.actions.map((action) => {
      const { name } = action;
      const times = timesTried(action, target.actions, seen);
      const isRare = strategy === 'rare' || times === 0;
      const rarity = isRare ? 100 / (10 + times) : 1;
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

type Actions = {
  readonly actions: readonly string[];
  readonly faults: readonly string[];
  readonly networks: readonly string[];
};

export function faultCoverage(
  { actions, faults, networks }: Actions,
  has: (feature: string) => boolean
) {
  const work = actions.filter((name) => !faults.includes(name));
  const missing: string[] = [];
  const withoutWork: string[] = [];
  let pairs = 0;
  for (const fault of faults) {
    if (!has(performedFeature(fault))) {
      missing.push(fault);
      continue;
    }
    const reached = work.filter((name) => has(`pair:${fault}>${name}`));
    if (reached.length === 0) withoutWork.push(fault);
    pairs += reached.length;
  }
  const phases = faults
    .flatMap((name) => FAULT_PHASES.map((phase) => `${name}@${phase}`))
    .filter((key) => has(`site:${key}`));
  const monitored = faults.filter((name) => has(`watch:${name}`));
  const reached = monitored.filter((name) => has(`site:${name}`));
  const delivery = networks.length ? ['network'] : [];
  const fired = reached.filter((name) => has(`fired:${name}`));
  return {
    missing,
    withoutWork,
    pairs,
    phases,
    unsweptPhases: phases.filter((key) => !has(`swept:${key}`)),
    uncheckedRecovery: [...reached, ...phases, ...delivery].filter(
      (key) => has(`swept:${key}`) && !has(`recovered:${key}`)
    ),
    unmonitored: faults.filter((name) => !monitored.includes(name)),
    unreached: monitored.filter((name) => !reached.includes(name)),
    notFired: reached.filter((name) => !has(`fired:${name}`)),
    unswept: [...fired, ...delivery].filter((name) => !has(`swept:${name}`)),
    fired,
  };
}

export type SearchBase = {
  readonly base: ScenarioOutcome;
  readonly only?: string;
  readonly phase?: FaultSearch['phase'];
};

function* offeredBy(
  base: ScenarioOutcome,
  faults: ReadonlySet<string>,
  network: ScenarioTarget | undefined
) {
  for (const entry of base.timeline) {
    for (const [only, sites] of Object.entries(entry.sites ?? {})) {
      if (!faults.has(only)) continue;
      for (const { phase } of sites.filter((site) => !site.fired))
        yield { base, only, phase };
    }
  }
  if (network && deliveryChanges(network, base).length)
    yield { base, only: 'network', phase: undefined };
}

export function targetOffers(
  bases: readonly ScenarioOutcome[],
  faults: ReadonlySet<string>,
  covered: ReadonlyMap<string, number>,
  {
    perBase,
    maxBases,
    network,
  }: {
    perBase: number;
    maxBases: number;
    network?: ScenarioTarget;
  }
) {
  const pending: SearchBase[] = [];
  const selected = new Set<string>();
  const seen = (key: string) => covered.has(key) || selected.has(key);
  let used = 0;
  for (const base of bases.toSorted(
    (a, b) => a.timeline.length - b.timeline.length
  )) {
    if (used >= maxBases) break;
    let attempts = 0;
    const delivery = seen('swept:network') ? undefined : network;
    for (const offer of offeredBy(base, faults, delivery)) {
      const { only, phase } = offer;
      const key = phase ? `swept:${only}@${phase}` : `swept:${only}`;
      if (seen(key)) continue;
      pending.push(offer);
      selected.add(key);
      if (++attempts >= perBase) break;
    }
    if (attempts) used++;
  }
  return pending;
}
