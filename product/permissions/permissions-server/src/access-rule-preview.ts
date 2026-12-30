import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { ruleOwnerKey } from '@product/permissions-shared/access-rules';
import {
  accessRulePreview,
  parseRules,
} from '@product/permissions-shared/manage-access-rules';
import { canAdminister } from './decide-on-server';
import { inspectAccess } from './inspect-access';

export const accessRulePreviewRunner = implementQuery(accessRulePreview, {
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
          : await inspectAccess(db, accountId, env.now().getTime()),
      history: rows.map((row) => ({
        revision: Number(row['revision']),
        reason: String(row['reason'] ?? ''),
        changedBy: String(row['changed_by'] ?? ''),
        createdAt: String(row['created_at']),
      })),
    };
  },
});
