import { policyAt } from '@platform/policy-shared/policy';
import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import { isAppearanceTheme } from '@product/permissions-shared/appearance-themes';
import { decideGrant } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { readAccess } from '@product/permissions-shared/read-access';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { spaceTheme } from '@product/spaces-shared/space-queries';

const DEFAULT_THEME = { theme: 'default' } as const;

export const spaceThemeRunner = implementQuery(spaceTheme, {
  async run({ db, env }, { spaceId }) {
    const [space] = await db.query(sql`
      SELECT s.theme, s.host_account_id
      FROM spaces AS s
      WHERE s.id = ${spaceId} AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL AND s.ended_at IS NULL
        AND s.host_id IS NOT NULL AND s.host_id <> ''
        AND s.theme_host_id = s.host_account_id
        AND COALESCE(s.host_member_id, s.host_account_id) = s.theme_host_id
        AND (
          s.host_account_id = ${env.accountId}
          OR EXISTS (
            SELECT 1 FROM spaces_users AS su
            WHERE su.id = ${spaceUserEntityId(spaceId, env.actorId)}
              AND su.space_id = s.id AND su.user_id = ${env.actorId}
              AND su.joined = ${true} AND su.deleted_at IS NULL
          )
        )
      LIMIT 1
    `);
    const theme = space?.['theme'];
    const host = space?.['host_account_id'];
    if (
      !isAppearanceTheme(theme) ||
      theme === 'default' ||
      typeof host !== 'string' ||
      !host
    )
      return DEFAULT_THEME;

    const nowMs = env.now().getTime();
    const { policy, facts } = await readAccess(
      db,
      accountAccessIdentity(host),
      nowMs
    );
    const decision = decideGrant({
      actorId: host,
      policy: policyAt(policy, nowMs),
      facts,
      key: PERMISSION.spacesApplyTheme,
      scope: { spacePresence: 'host', spaceInControl: true },
    });
    return decision.allowed ? { theme } : DEFAULT_THEME;
  },
});
