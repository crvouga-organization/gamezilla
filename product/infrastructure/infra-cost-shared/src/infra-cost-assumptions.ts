import { assert } from '@platform/assert-shared/singleton';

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

export type AssumptionBasis = 'measured' | 'code' | 'assumed';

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

function perRequest(total: number): number {
  assert.positive(
    MEASURED_PRODUCTION_WEEK.workerRequests,
    'the measured week must have requests'
  );
  return total / MEASURED_PRODUCTION_WEEK.workerRequests;
}

export const COST_ASSUMPTIONS = {
  playerHours: {
    label: 'Hours in the app per person per month',
    low: 4,
    expected: 10,
    high: 25,
    basis: 'assumed',
    source: 'No production count of time in the app',
  },
  sessions: {
    label: 'App opens per person per month',
    low: 12,
    expected: 30,
    high: 60,
    basis: 'assumed',
    source: 'Three times a week, daily, or twice a day',
  },
  statementsPerOpen: {
    label: 'Database statements to open the app when nothing changed',
    low: 11,
    expected: 13,
    high: 28,
    basis: 'measured',
    source:
      'Test world: 13 signed in, 14 for a guest, 11 with fewer features; high is a guest before unchanged answers',
  },
  statementsPerOnlineGame: {
    label: 'Database statements per person per online game',
    low: 90,
    expected: 139,
    high: 200,
    basis: 'measured',
    source:
      'Test world: a first match from search to result, with none for moves; low estimates a later match, where only the search (45) was counted',
  },
  changedQueriesPerOpen: {
    label: 'Lists that changed since the last app open',
    low: 2,
    expected: 6,
    high: 18,
    basis: 'assumed',
    source: 'About six after a game or a puzzle; high reads every list again',
  },
  activityChanges: {
    label: 'Changes between browsing, looking and playing per person per month',
    low: 8,
    expected: 21,
    high: 80,
    basis: 'assumed',
    source: 'About three per game played in the representative mix',
  },
  playIntensity: {
    label: 'Online play compared with the representative mix',
    low: 0.5,
    expected: 1,
    high: 3,
    basis: 'assumed',
    source: 'REPRESENTATIVE_MAU_MIX: 7 online games a month',
  },
  pageReportsPerSession: {
    label: 'Measurement reports per app open',
    low: 2,
    expected: 3,
    high: 6,
    basis: 'assumed',
    source: 'One each ten minutes and one on leaving, before the shared budget',
  },
  businessEvents: {
    label: 'Business events per person per month',
    low: 8,
    expected: 20,
    high: 60,
    basis: 'assumed',
    source: 'Sign-ins, games finished and purchases',
  },
  businessEventsPerWrite: {
    label: 'Business events saved in one archive write',
    low: 10,
    expected: 6,
    high: 1,
    basis: 'assumed',
    source: 'Events of one background round share a write',
  },
  cpuMsPerRequest: {
    label: 'Processor time per request (ms)',
    low: 13.7,
    expected: perRequest(MEASURED_PRODUCTION_WEEK.workerCpuMs),
    high: 25,
    basis: 'measured',
    source: `${DAILY_COST_CHECK}; low is its last day, high is the alert limit`,
  },
  objectRequestsPerRequest: {
    label: 'Durable Object calls per request',
    low: 0.4,
    expected: perRequest(MEASURED_PRODUCTION_WEEK.objectRequests),
    high: 2,
    basis: 'measured',
    source: `${DAILY_COST_CHECK}; busy Workers share calls, so it should fall`,
  },
  objectSecondsPerRequest: {
    label: 'Seconds a shared Durable Object stays awake per request',
    low: 0.2,
    expected: perRequest(MEASURED_PRODUCTION_WEEK.objectGbSeconds) / 0.125,
    high: 1,
    basis: 'measured',
    source: DAILY_COST_CHECK,
  },
  sharedObjects: {
    label: 'Shared Durable Objects that never sleep at scale',
    low: 1,
    expected: 2,
    high: 8,
    basis: 'code',
    source: 'The live hub and the metrics aggregate; high splits the hub',
  },
  rowsWrittenPerRequest: {
    label: 'Durable Object rows written per request',
    low: 0.3,
    expected: perRequest(MEASURED_PRODUCTION_WEEK.objectRowsWritten),
    high: 1.5,
    basis: 'measured',
    source: `${DAILY_COST_CHECK}, before saves were limited to one a second`,
  },
  rowsPerSave: {
    label: 'Rows in one save of the metric totals',
    low: 2,
    expected: 4,
    high: 12,
    basis: 'assumed',
    source: 'One save a second at most',
  },
  archiveWritesPerRequest: {
    label: 'Telemetry archive writes per request',
    low: 0.1,
    expected: perRequest(MEASURED_PRODUCTION_WEEK.r2ClassAOps),
    high: 0.8,
    basis: 'measured',
    source: `${DAILY_COST_CHECK}, before writes were batched`,
  },
  archiveReadsPerWrite: {
    label: 'Times each archived telemetry file is read',
    low: 2,
    expected:
      MEASURED_PRODUCTION_WEEK.r2ClassBOps /
      MEASURED_PRODUCTION_WEEK.r2ClassAOps,
    high: 12,
    basis: 'measured',
    source: `${DAILY_COST_CHECK}: health checks read the whole archive`,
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
  databaseHeadroom: {
    label: 'Queries needed per query the database plan must carry',
    low: 1.1,
    expected: 1 / 0.75,
    high: 3,
    basis: 'assumed',
    source:
      'Two smallest plans timed on a local copy; larger ones scaled by processor',
  },
  databaseKbPerPerson: {
    label: 'Database storage per monthly person (kB)',
    low: 20,
    expected: 50,
    high: 200,
    basis: 'assumed',
    source: 'No production size per account',
  },
  objectKbPerPerson: {
    label: 'Durable Object storage per monthly person (kB)',
    low: 8,
    expected: 20,
    high: 80,
    basis: 'assumed',
    source: 'Match rooms keep finished games for a while',
  },
  fileKbPerPerson: {
    label: 'File storage per monthly person (kB)',
    low: 20,
    expected: 50,
    high: 400,
    basis: 'assumed',
    source: 'Pictures and archived telemetry',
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
    assert.positive(value, `cost assumption ${id} must be positive`);
    values[id] = value;
  }
  if (!hasEveryValue(values))
    throw new Error('every cost assumption needs a value');
  return values;
}

export function scenarioValues(scenario: CostScenario): AssumptionValues {
  return assumptionValues((assumption) => assumption[scenario]);
}
