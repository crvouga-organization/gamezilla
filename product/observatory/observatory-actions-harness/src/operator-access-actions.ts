import sql from '@platform/sql-shared/sql';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { clientConfigTopic } from '@product/app-config-shared/sync-topics';
import { parsePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import {
  type AppPermission,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { refreshActorQueries } from '@product/test-world-harness/actions';
import {
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  signedInAccountOf,
} from '@product/test-world-harness/identity';

type OperatorGrant = {
  readonly accountId: string;
  readonly permissions: ReadonlySet<AppPermission>;
};

const granted = new WeakMap<ProductHarness, OperatorGrant>();
const OPERATOR_VERSION = 'operator-spec';

function hasGrant(value: unknown, expected: OperatorGrant): boolean {
  const policy = parsePermissionPolicy(value);
  const role = policy.roles[ROLE.admin];
  if (
    policy.version !== OPERATOR_VERSION ||
    !role?.when ||
    role.when === 'always'
  )
    return false;
  const accounts = role.when['accountId'];
  if (
    !Array.isArray(accounts) ||
    accounts.length !== 1 ||
    accounts[0] !== expected.accountId
  )
    return false;
  const permissions = role.permissions ?? [];
  return (
    permissions.length === expected.permissions.size &&
    [...expected.permissions].every((key) => permissions.includes(key))
  );
}

async function grantReceived(
  s: ProductHarness,
  actor: string,
  expected: OperatorGrant
): Promise<true | null> {
  const db = actorLocalSql(s, actor);
  if (db === null) return null;
  const rows = await db.query(sql<{ value: unknown }>`
    SELECT value FROM client_config
    WHERE id = ${'permission_policy'} AND deleted_at IS NULL`);
  return hasGrant(rows[0]?.value, expected) ? true : null;
}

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
    const grant = { accountId, permissions: all };
    const policy = {
      ...DEFAULT_PERMISSION_POLICY,
      version: OPERATOR_VERSION,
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
    if (!(await grantReceived(s, actor, grant))) {
      await Promise.resolve(refreshActorQueries.act(s, actor));
      await pollUntil(s, () => grantReceived(s, actor, grant), {
        maxMs: 10_000,
        description: `${actor}'s signed-in device to receive the Observatory permissions`,
      });
    }
    granted.set(s, grant);
  },
});
