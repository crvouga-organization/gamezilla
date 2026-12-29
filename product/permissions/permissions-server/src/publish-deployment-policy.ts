import type { Clock } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { EnsureClientConfigMaterialized } from '@product/app-config-server/ensure-client-config-materialized';
import { clientConfigChannels } from '@product/app-config-shared/sync-topics';
import type { PlanUsageLimits } from '@product/permissions-shared/permission-catalog';
import {
  buildPermissionPolicy,
  type UsageLimitsConfig,
} from '@product/permissions-shared/permission-policy';
import * as z from 'zod';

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

export type PublishDeploymentPolicyConfig = {
  readonly adminAccountIds: readonly string[];
  readonly usageLimits?: Partial<UsageLimitsConfig>;
  readonly usageLimitsJson?: string;
};

function isAdminList(
  value: readonly string[] | PublishDeploymentPolicyConfig
): value is readonly string[] {
  return Array.isArray(value);
}

function resolveUsageLimitsOverride(
  config: PublishDeploymentPolicyConfig
): Partial<UsageLimitsConfig> | undefined {
  const fromJson =
    config.usageLimitsJson !== undefined && config.usageLimitsJson.trim() !== ''
      ? parseUsageLimitsConfig(config.usageLimitsJson)
      : undefined;
  if (fromJson === undefined) return config.usageLimits;
  if (config.usageLimits === undefined) return fromJson;
  return { ...fromJson, ...config.usageLimits };
}

export async function publishDeploymentPolicy(
  db: SqlClient,
  clock: Clock,
  pubsub: PubSub | null,
  config: readonly string[] | PublishDeploymentPolicyConfig
): Promise<void> {
  const normalized: PublishDeploymentPolicyConfig = isAdminList(config)
    ? { adminAccountIds: config }
    : config;
  const usageLimits = resolveUsageLimitsOverride(normalized);
  const desired = buildPermissionPolicy({
    adminAccountIds: normalized.adminAccountIds,
    ...(usageLimits === undefined ? {} : { usageLimits }),
  });
  const result = await new EnsureClientConfigMaterialized(db, clock).execute({
    kind: 'admin',
    permissionPolicy: desired,
  });
  if (result.updated)
    await notifyChannels({
      pubsub,
      sql: db,
      now: () => clock.now(),
      topics: clientConfigChannels(),
      numbers: result.numbers,
      label: 'deployment-permission-policy',
    });
}
