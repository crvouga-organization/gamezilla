import type { Clock } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { EnsureClientConfigMaterialized } from '@product/app-config-server/ensure-client-config-materialized';
import { clientConfigChannels } from '@product/app-config-shared/sync-topics';
import {
  buildPermissionPolicy,
  parseUsageLimitsConfig,
  type UsageLimitsConfig,
} from '@product/permissions-shared/permission-policy';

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
