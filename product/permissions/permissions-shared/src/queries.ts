import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { membershipRulePreview } from './manage-membership-rules';
import { permissionRulesQuery } from './permission-rules-query';

export const PERMISSION_QUOTA_LEDGER_LIMIT = 5000;

export const permissionQuotaLedgerQuery = defineQuery({
  name: 'permissionQuotaLedger',
  changesWith: 'owner',
  limit: PERMISSION_QUOTA_LEDGER_LIMIT,
  async run(ctx) {
    const rows = await ctx.db.query(sql`
      SELECT
        id,
        owner_id,
        quota,
        idempotency_key,
        amount,
        consumed_at,
        policy_version,
        deleted_at
      FROM permissions_quota_ledger
      WHERE owner_id = ${ctx.env.actorId}
      ORDER BY consumed_at DESC NULLS LAST, id ASC
    `);
    return { permissions_quota_ledger: rows };
  },
});

export const PERMISSIONS_QUERIES = [
  permissionQuotaLedgerQuery,
  permissionRulesQuery,
  membershipRulePreview,
] as const;

export const PERMISSIONS_TOPIC_MAP = {
  permissions_rules: {
    topics(row) {
      const owner = row['owner_id'];
      return typeof owner === 'string'
        ? [`user:${owner}`]
        : ['system:client_config'];
    },
    rowImage: { publish: () => false },
  },
  permissions_rule_changes: {
    topics: () => [],
    rowImage: { publish: () => false },
  },
  permissions_quota_ledger: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
} satisfies TopicMap;
