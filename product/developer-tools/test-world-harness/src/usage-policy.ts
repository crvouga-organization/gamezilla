import { publishDeploymentPolicy } from '@product/permissions-server/publish-deployment-policy';
import {
  buildPermissionPolicy,
  type UsageLimitsConfig,
} from '@product/permissions-shared/permission-policy';
import { ensureActor, scenarioAction } from './actor-ui';

export const configureUsageLimits = scenarioAction({
  name: 'configureUsageLimits',
  act: async (s, actor: string, usageLimits: Partial<UsageLimitsConfig>) => {
    await ensureActor(s, actor);
    const { harness, session } = s;
    const server = harness.serverIds()[0] ?? '';
    const adminAccountIds = harness.serverEnv(server)?.adminAccountIds ?? [];
    await publishDeploymentPolicy(
      harness.serverSql.sqlClient,
      harness.clock,
      harness.server.events,
      buildPermissionPolicy({ adminAccountIds, usageLimits })
    );
    await session.waitForIdle();
  },
});
