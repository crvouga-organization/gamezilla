import type { Clock } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { EnsureClientConfigMaterialized } from '@product/app-config-server/ensure-client-config-materialized';
import { clientConfigChannels } from '@product/app-config-shared/sync-topics';
import type { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';

export async function publishDeploymentPolicy(
  db: SqlClient,
  clock: Clock,
  pubsub: PubSub | null,
  permissionPolicy: ReturnType<typeof buildPermissionPolicy>
): Promise<void> {
  const result = await new EnsureClientConfigMaterialized(db, clock).execute({
    kind: 'admin',
    permissionPolicy,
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
