import * as z from 'zod';

export type PlanUsageLimits = {
  readonly guest: number | null;
  readonly free: number | null;
  readonly paid: number | null;
};

export type UsageLimitsConfig = {
  readonly matchedGames: PlanUsageLimits;
  readonly onlineGames: PlanUsageLimits;
  readonly puzzlesPlayed: PlanUsageLimits;
  readonly ratedPuzzles: PlanUsageLimits;
  readonly puzzleHints: PlanUsageLimits;
  readonly hostedSpaces: PlanUsageLimits;
  readonly bugReports: PlanUsageLimits;
};

export const DEFAULT_USAGE_LIMITS: UsageLimitsConfig = {
  matchedGames: { guest: 10, free: 15, paid: null },
  onlineGames: { guest: 10, free: 25, paid: null },
  puzzlesPlayed: { guest: 25, free: 50, paid: null },
  ratedPuzzles: { guest: 20, free: null, paid: null },
  puzzleHints: { guest: 5, free: 15, paid: null },
  hostedSpaces: { guest: 1, free: 1, paid: null },
  bugReports: { guest: 20, free: 100, paid: 100 },
};

const limitValueSchema = z.number().int().min(0).nullable();

const planUsageLimitsSchema = z
  .object({
    guest: limitValueSchema,
    free: limitValueSchema,
    paid: limitValueSchema,
  })
  .strict();

const usageLimitsOverrideSchema = z
  .object({
    matchedGames: planUsageLimitsSchema.optional(),
    onlineGames: planUsageLimitsSchema.optional(),
    puzzlesPlayed: planUsageLimitsSchema.optional(),
    ratedPuzzles: planUsageLimitsSchema.optional(),
    puzzleHints: planUsageLimitsSchema.optional(),
    hostedSpaces: planUsageLimitsSchema.optional(),
    bugReports: planUsageLimitsSchema.optional(),
  })
  .strict();

const USAGE_LIMIT_KEYS: readonly (keyof UsageLimitsConfig)[] = [
  'matchedGames',
  'onlineGames',
  'puzzlesPlayed',
  'ratedPuzzles',
  'puzzleHints',
  'hostedSpaces',
  'bugReports',
];

export function parseUsageLimitsConfig(
  raw: unknown
): Partial<UsageLimitsConfig> {
  const candidate: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const parsed = usageLimitsOverrideSchema.parse(candidate);
  const result: { -readonly [K in keyof UsageLimitsConfig]?: PlanUsageLimits } =
    {};
  for (const key of USAGE_LIMIT_KEYS) {
    const value = parsed[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}

export function resolveUsageLimits(
  overrides?: Partial<UsageLimitsConfig>
): UsageLimitsConfig {
  if (overrides === undefined) return DEFAULT_USAGE_LIMITS;
  return {
    matchedGames: overrides.matchedGames ?? DEFAULT_USAGE_LIMITS.matchedGames,
    onlineGames: overrides.onlineGames ?? DEFAULT_USAGE_LIMITS.onlineGames,
    puzzlesPlayed:
      overrides.puzzlesPlayed ?? DEFAULT_USAGE_LIMITS.puzzlesPlayed,
    ratedPuzzles: overrides.ratedPuzzles ?? DEFAULT_USAGE_LIMITS.ratedPuzzles,
    puzzleHints: overrides.puzzleHints ?? DEFAULT_USAGE_LIMITS.puzzleHints,
    hostedSpaces: overrides.hostedSpaces ?? DEFAULT_USAGE_LIMITS.hostedSpaces,
    bugReports: overrides.bugReports ?? DEFAULT_USAGE_LIMITS.bugReports,
  };
}
