import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import {
  membershipRulePreview,
  parseRules,
} from '@product/permissions-shared/manage-membership-rules';
import { ruleOwnerKey } from '@product/permissions-shared/membership-rules';
import { canAdminister } from './decide-on-server';
import { inspectMembership } from './inspect-membership';

export const membershipRulePreviewRunner = implementQuery(
  membershipRulePreview,
  {
    authorize: ({ db, env }) => canAdminister(db, env, env.now().getTime()),
    async run({ db, env }, { accountId }) {
      const id = ruleOwnerKey(accountId);
      const rows = await db.query(sql`
      SELECT revision, settings, changed_by, reason, created_at FROM permissions_rule_changes
      WHERE rule_id = ${id} AND deleted_at IS NULL ORDER BY revision DESC LIMIT 20
    `);
      const current = rows[0];
      return {
        revision: Number(current?.['revision'] ?? 0),
        settings: current ? parseRules(current['settings']) : {},
        decisions:
          accountId === null
            ? []
            : await inspectMembership(db, accountId, env.now().getTime()),
        history: rows.map((row) => ({
          revision: Number(row['revision']),
          reason: String(row['reason'] ?? ''),
          changedBy: String(row['changed_by'] ?? ''),
          createdAt: String(row['created_at']),
        })),
      };
    },
  }
);
