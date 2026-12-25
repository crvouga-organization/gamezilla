import { EnsureClientConfigMaterialized } from '@libs/app-config-server-ts/ensure-client-config-materialized';
import { clientConfigChannels } from '@libs/app-config-shared-ts/sync-topics';
import {
  buildPermissionPolicy,
  parseUsageLimitsConfig,
  type UsageLimitsConfig,
} from '@libs/permissions-shared-ts/permission-policy';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { notifyChannels } from '@pkgs/sync-engine-server-ts/notify-channels';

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
      label: 'deployment-permission-policy',
    });
}
