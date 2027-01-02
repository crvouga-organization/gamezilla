import { assert } from '@platform/assert-shared/singleton';

import type { PlanetScaleTierId } from './infra-cost-model';

export const PRODUCTION_DATABASE_TIER: PlanetScaleTierId = 'PS_DEV_AWS_ARM';
export const PRODUCTION_DATABASE_CONNECTIONS = 10;

export type ProductionUsage = {
  readonly days: number;
  readonly workerRequests: number;
  readonly workerCpuMs: number;
  readonly objectRequests: number;
  readonly objectGbSeconds: number;
  readonly objectRowsRead: number;
  readonly objectRowsWritten: number;
  readonly objectStoredBytes: number;
  readonly r2ClassAOps: number;
  readonly r2ClassBOps: number;
  readonly r2StoredBytes: number;
};

export const MEASURED_PRODUCTION_WEEK: ProductionUsage = {
  days: 7,
  workerRequests: 463_890,
  workerCpuMs: 8_669_517,
  objectRequests: 540_691,
  objectGbSeconds: 32_097,
  objectRowsRead: 239_855,
  objectRowsWritten: 308_517,
  objectStoredBytes: 1_005_000_000,
  r2ClassAOps: 212_415,
  r2ClassBOps: 1_332_666,
  r2StoredBytes: 11_940_000_000,
};

type AssumptionBasis = 'measured' | 'code' | 'assumed';

export type CostAssumption = {
  readonly label: string;
  readonly low: number;
  readonly expected: number;
  readonly high: number;
  readonly basis: AssumptionBasis;
  readonly source: string;
};

export type CostScenario = 'low' | 'expected' | 'high';

const DAILY_COST_CHECK = 'Daily cost check, week of 2026-12-19';

export const COST_ASSUMPTIONS = {
  serverFree: {
    label: 'Share of people who never need the server in a month',
    low: 0,
    expected: 0,
    high: 0,
    basis: 'assumed',
    source:
      'Consistent Lichess player population: every active player plays online (0% guests)',
  },
  firstVisits: {
    label: 'First visits in a new browser per person per month',
    low: 0.2,
    expected: 0.5,
    high: 1,
    basis: 'assumed',
    source: 'Between a settled audience and one that is all new',
  },
  opens: {
    label: 'App opens per person per month',
    low: 7,
    expected: 14,
    high: 28,
    basis: 'assumed',
    source:
      'Lichess workload: ~14 opens/user/mo (54M monthly visits / 4M active users, Semrush Sep 2025)',
  },
  hours: {
    label: 'Hours in the app per person per month',
    low: 8,
    expected: 16,
    high: 32,
    basis: 'assumed',
    source:
      'Lichess workload: ~16 hours/user/mo estimated from Lichess concurrency',
  },
  signIns: {
    label: 'Sign-ins per known person per month',
    low: 0.05,
    expected: 0.1,
    high: 0.3,
    basis: 'assumed',
    source: 'People stay signed in; new accounts and new devices',
  },
  spaces: {
    label: 'Spaces opened and stopped per person per month',
    low: 2,
    expected: 6,
    high: 12,
    basis: 'assumed',
    source: 'One for every few evenings of play',
  },
  botGames: {
    label: 'Games against the computer per person per month',
    low: 5,
    expected: 10,
    high: 30,
    basis: 'assumed',
    source: 'One in three app opens, up to one a day',
  },
  puzzles: {
    label: 'Puzzles per person per month',
    low: 8,
    expected: 20,
    high: 60,
    basis: 'assumed',
    source: 'Two a week, five a week, or two a day',
  },
  onlineMatches: {
    label: 'Online matches per known person per month',
    low: 24,
    expected: 48,
    high: 75,
    basis: 'assumed',
    source:
      'Lichess workload: ~48 rated match seats/user/mo (95M rated games × 2 / 4M users); high is all ~150M games (~75)',
  },
  friendGames: {
    label: 'Games with friends per known person per month',
    low: 1,
    expected: 2,
    high: 6,
    basis: 'assumed',
    source: 'Most people play alone or against strangers',
  },
  movesPerMatch: {
    label: 'Moves per person in a match with others',
    low: 15,
    expected: 35,
    high: 60,
    basis: 'assumed',
    source: 'A chess game lasts about 35 moves each; most games are shorter',
  },
  accountsPerActive: {
    label: 'Accounts kept per known person active in the month',
    low: 1.5,
    expected: 3,
    high: 6,
    basis: 'assumed',
    source: 'People who stopped playing keep their account',
  },
  ownTraffic: {
    label: 'Our own checks and releases compared with the measured week',
    low: 0.15,
    expected: 0.4,
    high: 1,
    basis: 'assumed',
    source:
      'Each check opens the app as a new visitor, who no longer asks the server; only the daily check after the release can confirm it',
  },
  ownFiles: {
    label: 'Stored files of our own compared with the measured week',
    low: 0.4,
    expected: 0.8,
    high: 1.2,
    basis: 'assumed',
    source:
      'Releases share unchanged files and telemetry is batched; high is the last week of December',
  },
  pageReportsPerOpen: {
    label: 'Measurement reports per app open',
    low: 2,
    expected: 3,
    high: 6,
    basis: 'assumed',
    source: 'One each ten minutes and one on leaving, before the shared budget',
  },
  cpuMsPerRequest: {
    label: 'Processor time per request (ms)',
    low: 13.7,
    expected: 25,
    high: 50,
    basis: 'measured',
    source: `${DAILY_COST_CHECK}: 13.7 on its last day, 18.7 on average; requests now carry more work each, so the plan is the alert limit`,
  },
  objectMsPerCall: {
    label: 'Time a room or hub is awake per call (ms)',
    low: 30,
    expected: 100,
    high: 400,
    basis: 'assumed',
    source: `${DAILY_COST_CHECK}: 475 over all objects, most of it the metric totals, which wait up to a second to save`,
  },
  objectMsPerMessage: {
    label: 'Time a room is awake per move or message (ms)',
    low: 5,
    expected: 20,
    high: 100,
    basis: 'assumed',
    source: 'A move is judged in memory; high wakes the room for every move',
  },
  telemetryCallsPerRequest: {
    label: 'Calls to the metric totals per request',
    low: 0,
    expected: 0,
    high: 0,
    basis: 'code',
    source:
      '#6291/#6298 removed PUBSUB_HUB("metrics-aggregate") DO calls; adaptive direct R2 OTLP metric exports are charged under fileWrites',
  },
  logBytesPerRequest: {
    label: 'Platform log bytes kept per request',
    low: 75,
    expected: 150,
    high: 600,
    basis: 'assumed',
    source: 'One event in ten is kept (head_sampling_rate)',
  },
  peakToAverage: {
    label: 'Busiest hour compared with the average hour',
    low: 2.5,
    expected: 4,
    high: 8,
    basis: 'assumed',
    source: 'Players spread over time zones, or mostly in one',
  },
  statementsPerProcessor: {
    label: 'Statements a second one database processor carries',
    low: 12_000,
    expected: 5_760,
    high: 3_000,
    basis: 'measured',
    source:
      'Two smallest plans timed on a local copy; larger ones scaled by processor',
  },
  databaseReserve: {
    label: 'Room the database plan keeps above the busiest hour',
    low: 1.1,
    expected: 1.33,
    high: 2,
    basis: 'assumed',
    source: 'A quarter of the processor stays free',
  },
  diskPerValueByte: {
    label: 'Database disk bytes per byte of values',
    low: 1.6,
    expected: 2.5,
    high: 4,
    basis: 'assumed',
    source: 'Row headers, indexes and free space in pages',
  },
  accountBytes: {
    label: 'Bytes of values an account keeps',
    low: 4_000,
    expected: 8_000,
    high: 20_000,
    basis: 'assumed',
    source: 'Test world: 3,345 at sign-in, ratings and first results on top',
  },
  roomBytesPerAccount: {
    label: 'Room storage per account (bytes)',
    low: 12_000,
    expected: 16_000,
    high: 60_000,
    basis: 'assumed',
    source: 'One open space; finished matches and stopped spaces are emptied',
  },
  fileBytesPerSpace: {
    label: 'Bytes of the file a stopped space leaves',
    low: 2_000,
    expected: 5_000,
    high: 20_000,
    basis: 'assumed',
    source: 'The last state of a space with a few games',
  },
} as const satisfies Readonly<Record<string, CostAssumption>>;

export type AssumptionId = keyof typeof COST_ASSUMPTIONS;
export type AssumptionValues = Readonly<Record<AssumptionId, number>>;

function isAssumptionId(id: string): id is AssumptionId {
  return Object.hasOwn(COST_ASSUMPTIONS, id);
}

export const ASSUMPTION_IDS: readonly AssumptionId[] =
  Object.keys(COST_ASSUMPTIONS).filter(isAssumptionId);

function hasEveryValue(
  values: Partial<AssumptionValues>
): values is AssumptionValues {
  return ASSUMPTION_IDS.every((id) => values[id] !== undefined);
}

export function assumptionValues(
  pick: (assumption: CostAssumption, id: AssumptionId) => number
): AssumptionValues {
  const values: Partial<Record<AssumptionId, number>> = {};
  for (const id of ASSUMPTION_IDS) {
    const value = pick(COST_ASSUMPTIONS[id], id);
    if (id === 'serverFree') {
      assert.nonNegative(
        value,
        'cost assumption serverFree must be non-negative'
      );
      assert.ok(value < 1, 'cost assumption serverFree must stay below 1');
    } else if (id === 'telemetryCallsPerRequest') {
      assert.nonNegative(
        value,
        'cost assumption telemetryCallsPerRequest must be non-negative'
      );
    } else {
      assert.positive(value, `cost assumption ${id} must be positive`);
    }
    values[id] = value;
  }
  if (!hasEveryValue(values))
    throw new Error('every cost assumption needs a value');
  return values;
}

export function scenarioValues(scenario: CostScenario): AssumptionValues {
  return assumptionValues((assumption) => assumption[scenario]);
}
