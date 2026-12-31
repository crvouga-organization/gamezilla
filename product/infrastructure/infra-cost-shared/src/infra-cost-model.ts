import { assert } from '@platform/assert-shared/singleton';

export const COST_MODEL_VERSION = '2026-12-v11';

const MILLION = 1_000_000;

export const CLOUDFLARE_PLAN_USD = 5;
export const OBJECT_MEMORY_GB = 0.125;

export const PLANETSCALE_TIER_IDS = [
  'PS_DEV_AWS_ARM',
  'PS_10',
  'PS_20',
  'PS_40',
  'PS_80',
  'PS_160',
  'PS_320',
  'PS_640',
  'PS_1280',
  'PS_2560',
] as const;

export type PlanetScaleTierId = (typeof PLANETSCALE_TIER_IDS)[number];

type PlanetScaleTierSpec = {
  readonly processors: number;
  readonly monthlyFixedUsd: number;
  readonly threeNodesUsd: number;
  readonly includedStorageGb: number;
  readonly includedSentGb: number;
};

const LARGER = { includedStorageGb: 10, includedSentGb: 100 } as const;

export const PLANETSCALE_TIERS: Readonly<
  Record<PlanetScaleTierId, PlanetScaleTierSpec>
> = {
  PS_DEV_AWS_ARM: {
    processors: 1 / 16,
    monthlyFixedUsd: 5,
    threeNodesUsd: 15,
    includedStorageGb: 10,
    includedSentGb: 10,
  },
  PS_10: {
    ...LARGER,
    processors: 1 / 8,
    monthlyFixedUsd: 10,
    threeNodesUsd: 30,
  },
  PS_20: {
    ...LARGER,
    processors: 1 / 4,
    monthlyFixedUsd: 17,
    threeNodesUsd: 50,
  },
  PS_40: {
    ...LARGER,
    processors: 1 / 2,
    monthlyFixedUsd: 28,
    threeNodesUsd: 83,
  },
  PS_80: {
    ...LARGER,
    processors: 1,
    monthlyFixedUsd: 50,
    threeNodesUsd: 148,
  },
  PS_160: {
    ...LARGER,
    processors: 2,
    monthlyFixedUsd: 96,
    threeNodesUsd: 286,
  },
  PS_320: {
    ...LARGER,
    processors: 4,
    monthlyFixedUsd: 190,
    threeNodesUsd: 570,
  },
  PS_640: {
    ...LARGER,
    processors: 8,
    monthlyFixedUsd: 379,
    threeNodesUsd: 1_135,
  },
  PS_1280: {
    ...LARGER,
    processors: 16,
    monthlyFixedUsd: 755,
    threeNodesUsd: 2_265,
  },
  PS_2560: {
    ...LARGER,
    processors: 32,
    monthlyFixedUsd: 1_510,
    threeNodesUsd: 4_529,
  },
};

type Meter = {
  readonly name: string;
  readonly included: number;
  readonly usdPerUnit: number;
};

const METERS = {
  workerRequests: {
    name: 'Requests',
    included: 10 * MILLION,
    usdPerUnit: 0.3 / MILLION,
  },
  workerCpuMs: {
    name: 'Processor time of requests',
    included: 30 * MILLION,
    usdPerUnit: 0.02 / MILLION,
  },
  objectRequests: {
    name: 'Calls to rooms and hubs',
    included: MILLION,
    usdPerUnit: 0.15 / MILLION,
  },
  objectGbSeconds: {
    name: 'Time rooms and hubs are awake',
    included: 400_000,
    usdPerUnit: 12.5 / MILLION,
  },
  objectRowsRead: {
    name: 'Room rows read',
    included: 25_000 * MILLION,
    usdPerUnit: 0.001 / MILLION,
  },
  objectRowsWritten: {
    name: 'Room rows written',
    included: 50 * MILLION,
    usdPerUnit: 1 / MILLION,
  },
  objectStoredGb: { name: 'Room storage', included: 5, usdPerUnit: 0.2 },
  fileWrites: {
    name: 'File writes',
    included: MILLION,
    usdPerUnit: 4.5 / MILLION,
  },
  fileReads: {
    name: 'File reads',
    included: 10 * MILLION,
    usdPerUnit: 0.36 / MILLION,
  },
  filesStoredGb: { name: 'File storage', included: 10, usdPerUnit: 0.0185 },
  logGb: { name: 'Platform logs', included: 50, usdPerUnit: 0.25 },
  databaseStoredGb: {
    name: 'Database storage',
    included: 10,
    usdPerUnit: 0.125,
  },
  databaseSentGb: {
    name: 'Data leaving the database',
    included: 10,
    usdPerUnit: 0.06,
  },
} as const satisfies Readonly<Record<string, Meter>>;

export type MeterId = keyof typeof METERS;
export type MonthlyUsage = Readonly<Record<MeterId, number>>;

function isMeterId(id: string): id is MeterId {
  return Object.hasOwn(METERS, id);
}

const METER_IDS: readonly MeterId[] = Object.keys(METERS).filter(isMeterId);

export const NO_USAGE: MonthlyUsage = {
  workerRequests: 0,
  workerCpuMs: 0,
  objectRequests: 0,
  objectGbSeconds: 0,
  objectRowsRead: 0,
  objectRowsWritten: 0,
  objectStoredGb: 0,
  fileWrites: 0,
  fileReads: 0,
  filesStoredGb: 0,
  logGb: 0,
  databaseStoredGb: 0,
  databaseSentGb: 0,
};

export type BillLine = {
  readonly id: MeterId | 'cloudflarePlan' | 'databasePlan';
  readonly name: string;
  readonly used: number;
  readonly included: number;
  readonly usd: number;
};

export type MonthlyBill = {
  readonly tier: PlanetScaleTierId;
  readonly plansUsd: number;
  readonly meteredUsd: number;
  readonly totalUsd: number;
  readonly lines: readonly BillLine[];
};

function plan(
  id: 'cloudflarePlan' | 'databasePlan',
  name: string,
  usd: number
): BillLine {
  return { id, name, used: 1, included: 0, usd };
}

export function monthlyBill(
  usage: MonthlyUsage,
  tier: PlanetScaleTierId
): MonthlyBill {
  const { monthlyFixedUsd, includedStorageGb, includedSentGb } =
    PLANETSCALE_TIERS[tier];
  const includedInPlan: Partial<Record<MeterId, number>> = {
    databaseStoredGb: includedStorageGb,
    databaseSentGb: includedSentGb,
  };
  const metered = METER_IDS.map((id): BillLine => {
    const { name, usdPerUnit, included } = METERS[id];
    const used = usage[id];
    assert.ok(
      Number.isFinite(used) && used >= 0,
      `monthly usage ${id} must be a non-negative number`
    );
    const free = includedInPlan[id] ?? included;
    const usd = Math.max(0, used - free) * usdPerUnit;
    return { id, name, used, included: free, usd };
  });
  const meteredUsd = metered.reduce((sum, line) => sum + line.usd, 0);
  const plansUsd = CLOUDFLARE_PLAN_USD + monthlyFixedUsd;
  return {
    tier,
    plansUsd,
    meteredUsd,
    totalUsd: plansUsd + meteredUsd,
    lines: [
      plan('cloudflarePlan', 'Cloudflare plan', CLOUDFLARE_PLAN_USD),
      plan('databasePlan', 'Database plan', monthlyFixedUsd),
      ...metered,
    ],
  };
}

export function meteredUsd(usage: MonthlyUsage): number {
  return METER_IDS.reduce((sum, id) => {
    assert.ok(usage[id] >= 0, `usage ${id} must be a non-negative number`);
    return sum + usage[id] * METERS[id].usdPerUnit;
  }, 0);
}

function usageFromBill(bill: MonthlyBill): MonthlyUsage {
  const usage: Record<MeterId, number> = { ...NO_USAGE };
  for (const line of bill.lines) {
    if (line.id !== 'cloudflarePlan' && line.id !== 'databasePlan')
      usage[line.id] = line.used;
  }
  return usage;
}

export const METER_CATALOG = {
  ids: METER_IDS,
  specs: METERS,
  usageFromBill,
} as const;

export function addUsage(a: MonthlyUsage, b: MonthlyUsage): MonthlyUsage {
  const sum: Record<MeterId, number> = { ...NO_USAGE };
  for (const id of METER_IDS) sum[id] = a[id] + b[id];
  return sum;
}
