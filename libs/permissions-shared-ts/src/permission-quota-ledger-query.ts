import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';

export const PERMISSION_QUOTA_LEDGER_LIMIT = 5000;

export const permissionQuotaLedgerQuery = defineQuery({
  name: 'permissionQuotaLedger',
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
