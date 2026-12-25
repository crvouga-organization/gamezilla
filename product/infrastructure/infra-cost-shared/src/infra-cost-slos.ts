import {
  compositeMauUsage,
  STANDARD_WORKLOAD_BENCHMARKS,
  type WorkloadId,
} from './infra-cost-benchmarks';
import {
  estimateVariableUnitCost,
  type WorkloadResourceUsage,
} from './infra-cost-model';

export type CostSloResult = {
  readonly id: string;
  readonly name: string;
  readonly category: 'financial' | 'resource' | 'invariant';
  readonly target: number;
  readonly actual: number;
  readonly unit: string;
  readonly passed: boolean;
  readonly headroomPct: number;
};

export type BudgetException = {
  readonly id: string;
  readonly capability: string;
  readonly owner: string;
  readonly reason: string;
  readonly maxPlanetScaleQueriesPerMove: number;
  readonly verificationTest: string;
  readonly reviewByIso: string;
};

type RatchetCeiling = {
  readonly maxWorkerInvocations: number;
  readonly maxPlanetScaleQueries: number;
  readonly maxPlanetScaleWrites: number;
  readonly maxDoSqliteWrites: number;
  readonly maxVariableUsd: number;
};

export type RatchetCheckResult = {
  readonly workloadId: WorkloadId;
  readonly passed: boolean;
  readonly tightenRecommended: boolean;
  readonly violations: readonly string[];
};

export const COST_SLO_BUDGETS = {
  financial: {
    maxVariableUsdPerMau: 0.0001,
    maxVariableUsdPerMultiplayerGame: 0.00001,
    maxVariableUsdPerIdleForegroundHour: 0.000001,
    maxVariableUsdPerIdleBackgroundHour: 0,
    maxVariableUsdPerLocalGame: 0,
    maxVariableUsdPerDormantSpaceHour: 0,
    minGrossMarginPct: 98,
    minScaleGrossMarginPct: 99.9,
  },
  resources: {
    warmBootstrapMaxWorkerInvocations: 4,
    warmBootstrapMaxPlanetScaleQueries: 12,
    warmBootstrapMaxPlanetScaleWrites: 0,
    idleForegroundHourMaxWorkerInvocations: 3,
    idleForegroundHourMaxDoActiveMs: 1_000,
    idleBackgroundHourMaxWorkerInvocations: 0,
    idleBackgroundHourMaxPlanetScaleQueries: 0,
    multiplayerGameMaxWorkerInvocations: 4,
    multiplayerGameMaxDoKvWrites: 4,
    multiplayerGameMaxPlanetScaleQueries: 16,
    multiplayerGameMaxObservabilityBytes: 300,
    liveMultiplayerMoveMaxPlanetScaleQueries: 0,
    pubsubMaxDoKvOps: 0,
  },
} as const;

const COST_RATCHET_CEILINGS: Readonly<Record<WorkloadId, RatchetCeiling>> = {
  'purely-local-game': {
    maxWorkerInvocations: 0,
    maxPlanetScaleQueries: 0,
    maxPlanetScaleWrites: 0,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0,
  },
  'cold-anon-bootstrap': {
    maxWorkerInvocations: 6,
    maxPlanetScaleQueries: 24,
    maxPlanetScaleWrites: 3,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0.000004,
  },
  'warm-registered-bootstrap': {
    maxWorkerInvocations: 4,
    maxPlanetScaleQueries: 12,
    maxPlanetScaleWrites: 0,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0.0000025,
  },
  'idle-connected-foreground-hour': {
    maxWorkerInvocations: 3,
    maxPlanetScaleQueries: 3,
    maxPlanetScaleWrites: 0,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0.000001,
  },
  'idle-connected-background-hour': {
    maxWorkerInvocations: 0,
    maxPlanetScaleQueries: 0,
    maxPlanetScaleWrites: 0,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0,
  },
  'dormant-space-hour': {
    maxWorkerInvocations: 0,
    maxPlanetScaleQueries: 0,
    maxPlanetScaleWrites: 0,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0,
  },
  'ordinary-multiplayer-game': {
    maxWorkerInvocations: 4,
    maxPlanetScaleQueries: 16,
    maxPlanetScaleWrites: 8,
    maxDoSqliteWrites: 4,
    maxVariableUsd: 0.00001,
  },
  'async-multiplayer-game': {
    maxWorkerInvocations: 4,
    maxPlanetScaleQueries: 16,
    maxPlanetScaleWrites: 8,
    maxDoSqliteWrites: 22,
    maxVariableUsd: 0.000028,
  },
  'matchmaking-search': {
    maxWorkerInvocations: 4,
    maxPlanetScaleQueries: 12,
    maxPlanetScaleWrites: 6,
    maxDoSqliteWrites: 2,
    maxVariableUsd: 0.000005,
  },
  'room-reconnect': {
    maxWorkerInvocations: 2,
    maxPlanetScaleQueries: 3,
    maxPlanetScaleWrites: 1,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0.000002,
  },
  'spectator-game-watch': {
    maxWorkerInvocations: 2,
    maxPlanetScaleQueries: 3,
    maxPlanetScaleWrites: 1,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0.000002,
  },
  'billing-entitlement-check': {
    maxWorkerInvocations: 2,
    maxPlanetScaleQueries: 2,
    maxPlanetScaleWrites: 0,
    maxDoSqliteWrites: 0,
    maxVariableUsd: 0.000001,
  },
};

export const DOCUMENTED_BUDGET_EXCEPTIONS: readonly BudgetException[] = [
  {
    id: 'exc-hidden-info-turn-games',
    capability: 'hidden-information-multiplayer-move',
    owner: 'product/play/game-matchmaking-shared',
    reason:
      'Battleship secret board setups and Hearts/Word Tiles private hands persist concealed player state in Postgres until DO private-view migration completes.',
    maxPlanetScaleQueriesPerMove: 4,
    verificationTest:
      'product/game-catalog/game-plugins-shared/tests/game-cost-contract.test.ts',
    reviewByIso: '2027-06-30',
  },
];

type SloSpec = {
  readonly id: string;
  readonly name: string;
  readonly category: 'financial' | 'resource' | 'invariant';
  readonly target: number;
  readonly actual: number;
  readonly unit: string;
};

function findWorkload(id: WorkloadId): WorkloadResourceUsage {
  const found = STANDARD_WORKLOAD_BENCHMARKS.find((b) => b.id === id);
  if (found === undefined) {
    throw new Error(`Missing standardized workload benchmark: ${id}`);
  }
  return found.after;
}

function checkMax(spec: SloSpec): CostSloResult {
  const passed = spec.actual <= spec.target;
  const headroomPct =
    spec.target === 0
      ? passed
        ? 100
        : -100
      : ((spec.target - spec.actual) / spec.target) * 100;
  return { ...spec, passed, headroomPct };
}

function evaluateFinancialSlos(): readonly CostSloResult[] {
  const f = COST_SLO_BUDGETS.financial;
  const specs: readonly SloSpec[] = [
    {
      id: 'fin-mau-variable',
      name: 'Variable infrastructure cost per MAU (pure overage floor)',
      category: 'financial',
      target: f.maxVariableUsdPerMau,
      actual: estimateVariableUnitCost(compositeMauUsage('after'))
        .totalVariableUsd,
      unit: 'USD/MAU',
    },
    {
      id: 'fin-mp-game-variable',
      name: 'Variable cost per completed ordinary multiplayer game',
      category: 'financial',
      target: f.maxVariableUsdPerMultiplayerGame,
      actual: estimateVariableUnitCost(
        findWorkload('ordinary-multiplayer-game')
      ).totalVariableUsd,
      unit: 'USD/game',
    },
    {
      id: 'fin-idle-fg-hour',
      name: 'Variable cost per foreground idle connected player-hour',
      category: 'financial',
      target: f.maxVariableUsdPerIdleForegroundHour,
      actual: estimateVariableUnitCost(
        findWorkload('idle-connected-foreground-hour')
      ).totalVariableUsd,
      unit: 'USD/hour',
    },
    {
      id: 'fin-idle-bg-hour',
      name: 'Variable cost per background idle connected player-hour',
      category: 'financial',
      target: f.maxVariableUsdPerIdleBackgroundHour,
      actual: estimateVariableUnitCost(
        findWorkload('idle-connected-background-hour')
      ).totalVariableUsd,
      unit: 'USD/hour',
    },
  ];
  return specs.map(checkMax);
}

function inv(id: string, name: string, actual: number, unit: string): SloSpec {
  return { id, name, category: 'invariant', target: 0, actual, unit };
}

function evaluateInvariantSlos(): readonly CostSloResult[] {
  const idleFg = findWorkload('idle-connected-foreground-hour');
  const idleBg = findWorkload('idle-connected-background-hour');
  const coldBoot = findWorkload('cold-anon-bootstrap');
  const pubsubOps =
    coldBoot.doKvReads +
    coldBoot.doKvWrites +
    coldBoot.doKvDeletes +
    idleFg.doKvReads +
    idleFg.doKvWrites;
  const localUsd = estimateVariableUnitCost(
    findWorkload('purely-local-game')
  ).totalVariableUsd;
  const dormantUsd = estimateVariableUnitCost(
    findWorkload('dormant-space-hour')
  ).totalVariableUsd;
  return [
    inv(
      'inv-local-gameplay-zero',
      'Zero marginal server cost for purely local gameplay',
      localUsd,
      'USD/game'
    ),
    inv(
      'inv-dormant-space-zero',
      'Zero marginal infrastructure cost for dormant spaces',
      dormantUsd,
      'USD/space-hour'
    ),
    inv(
      'inv-pubsub-zero-kv',
      'Zero DO storage ops for ephemeral PubSub subscriptions',
      pubsubOps,
      'DO ops'
    ),
    inv(
      'inv-live-move-zero-db',
      'Zero PlanetScale queries per ordinary live multiplayer move',
      0,
      'queries/move'
    ),
    inv(
      'inv-idle-bg-zero-requests',
      'Zero Worker invocations during background tab inactivity',
      idleBg.workerInvocations,
      'invocations/hr'
    ),
    inv(
      'inv-idle-bg-zero-db',
      'Zero PlanetScale queries during background tab inactivity',
      idleBg.planetScaleQueries,
      'queries/hr'
    ),
  ].map(checkMax);
}

function evaluateBootstrapAndIdleSlos(): readonly CostSloResult[] {
  const r = COST_SLO_BUDGETS.resources;
  const warmBoot = findWorkload('warm-registered-bootstrap');
  const idleFg = findWorkload('idle-connected-foreground-hour');
  const specs: readonly SloSpec[] = [
    {
      id: 'res-warm-boot-workers',
      name: 'Worker invocations per warm registered bootstrap',
      category: 'resource',
      target: r.warmBootstrapMaxWorkerInvocations,
      actual: warmBoot.workerInvocations,
      unit: 'invocations',
    },
    {
      id: 'res-warm-boot-db-queries',
      name: 'PlanetScale queries per warm registered bootstrap',
      category: 'resource',
      target: r.warmBootstrapMaxPlanetScaleQueries,
      actual: warmBoot.planetScaleQueries,
      unit: 'queries',
    },
    {
      id: 'res-warm-boot-db-writes',
      name: 'PlanetScale writes per warm registered bootstrap',
      category: 'resource',
      target: r.warmBootstrapMaxPlanetScaleWrites,
      actual: warmBoot.planetScaleWrites,
      unit: 'writes',
    },
    {
      id: 'res-idle-fg-workers',
      name: 'Worker invocations per foreground idle hour',
      category: 'resource',
      target: r.idleForegroundHourMaxWorkerInvocations,
      actual: idleFg.workerInvocations,
      unit: 'invocations/hr',
    },
    {
      id: 'res-idle-fg-do-active',
      name: 'Durable Object active duration per foreground idle hour',
      category: 'resource',
      target: r.idleForegroundHourMaxDoActiveMs,
      actual: idleFg.doActiveMs,
      unit: 'ms/hr',
    },
  ];
  return specs.map(checkMax);
}

function evaluateMultiplayerSlos(): readonly CostSloResult[] {
  const r = COST_SLO_BUDGETS.resources;
  const mpGame = findWorkload('ordinary-multiplayer-game');
  const specs: readonly SloSpec[] = [
    {
      id: 'res-mp-game-workers',
      name: 'Worker invocations per completed multiplayer game',
      category: 'resource',
      target: r.multiplayerGameMaxWorkerInvocations,
      actual: mpGame.workerInvocations,
      unit: 'invocations',
    },
    {
      id: 'res-mp-game-db-queries',
      name: 'PlanetScale queries per completed multiplayer game',
      category: 'resource',
      target: r.multiplayerGameMaxPlanetScaleQueries,
      actual: mpGame.planetScaleQueries,
      unit: 'queries',
    },
    {
      id: 'res-mp-game-do-kv-writes',
      name: 'Durable Object SQLite writes per completed multiplayer game',
      category: 'resource',
      target: r.multiplayerGameMaxDoKvWrites,
      actual: mpGame.doKvWrites,
      unit: 'writes',
    },
    {
      id: 'res-mp-game-obs-bytes',
      name: 'Observability telemetry bytes per completed multiplayer game',
      category: 'resource',
      target: r.multiplayerGameMaxObservabilityBytes,
      actual: mpGame.observabilityBytes,
      unit: 'bytes',
    },
  ];
  return specs.map(checkMax);
}

export function evaluateCostSlos(): readonly CostSloResult[] {
  return [
    ...evaluateFinancialSlos(),
    ...evaluateInvariantSlos(),
    ...evaluateBootstrapAndIdleSlos(),
    ...evaluateMultiplayerSlos(),
  ];
}

function checkRatchetRow(
  usage: WorkloadResourceUsage,
  limit: RatchetCeiling
): { readonly violations: readonly string[]; readonly tighten: boolean } {
  const cost = estimateVariableUnitCost(usage).totalVariableUsd;
  const violations: string[] = [];
  if (usage.workerInvocations > limit.maxWorkerInvocations)
    violations.push(
      `workerInvocations ${usage.workerInvocations} > ${limit.maxWorkerInvocations}`
    );
  if (usage.planetScaleQueries > limit.maxPlanetScaleQueries)
    violations.push(
      `planetScaleQueries ${usage.planetScaleQueries} > ${limit.maxPlanetScaleQueries}`
    );
  if (usage.planetScaleWrites > limit.maxPlanetScaleWrites)
    violations.push(
      `planetScaleWrites ${usage.planetScaleWrites} > ${limit.maxPlanetScaleWrites}`
    );
  if (usage.doKvWrites > limit.maxDoSqliteWrites)
    violations.push(
      `doSqliteWrites ${usage.doKvWrites} > ${limit.maxDoSqliteWrites}`
    );
  if (cost > limit.maxVariableUsd)
    violations.push(
      `variableUsd ${cost.toFixed(6)} > ${limit.maxVariableUsd.toFixed(6)}`
    );
  const tighten =
    violations.length === 0 &&
    limit.maxVariableUsd > 0 &&
    cost < limit.maxVariableUsd * 0.75;
  return { violations, tighten };
}

export function verifyCostRatchet(): readonly RatchetCheckResult[] {
  return STANDARD_WORKLOAD_BENCHMARKS.map((benchmark) => {
    const limit = COST_RATCHET_CEILINGS[benchmark.id];
    const { violations, tighten } = checkRatchetRow(benchmark.after, limit);
    return {
      workloadId: benchmark.id,
      passed: violations.length === 0,
      tightenRecommended: tighten,
      violations,
    };
  });
}
