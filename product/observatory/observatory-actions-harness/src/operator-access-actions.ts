import sql from '@platform/sql-shared/sql';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { clientConfigTopic } from '@product/app-config-shared/sync-topics';
import {
  type AppPermission,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';

const granted = new WeakMap<
  ProductHarness,
  { readonly accountId: string; readonly permissions: Set<AppPermission> }
>();

export const grantOperatorPermissions = scenarioAction({
  name: 'grantOperatorPermissions',
  act: async (s, actor: string, permissions: readonly AppPermission[]) => {
    const accountId = await signedInAccountOf(s, actor);
    if (accountId === null)
      throw new Error('An operator needs a normal signed-in account');
    const before = granted.get(s);
    const all = new Set(
      before?.accountId === accountId ? before.permissions : []
    );
    for (const permission of permissions) all.add(permission);
    granted.set(s, { accountId, permissions: all });
    const policy = {
      ...DEFAULT_PERMISSION_POLICY,
      version: 'operator-spec',
      roles: {
        ...DEFAULT_PERMISSION_POLICY.roles,
        [ROLE.admin]: {
          when: { accountId: [accountId] },
          permissions: [...all],
        },
      },
    };
    const db = s.harness.serverSql.sqlClient;
    const now = new Date(s.harness.clock.now()).toISOString();
    await db.run(
      sql`UPDATE client_config SET value = ${JSON.stringify(policy)}, updated_at = ${now} WHERE id = ${'permission_policy'}`
    );
    if (s.harness.server.events !== null)
      await notifyChannels({
        pubsub: s.harness.server.events,
        sql: db,
        tables: ['client_config'],
        topics: [clientConfigTopic()],
        now: s.harness.clock.now,
        label: 'operator-permission-fixture',
      });
    await s.session.waitForIdle();
  },
});
