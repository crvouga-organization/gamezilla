import sql from '@platform/sql-shared/sql';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';

export const PERMISSIONS_PRIVACY = {
  name: 'usage',
  tables: [
    'permissions_quota_ledger',
    'permissions_rules',
    'permissions_rule_changes',
  ],
  snapshot: async ({ tx, env }) =>
    tx.query(
      sql<
        Record<string, unknown>
      >`SELECT quota, amount, consumed_at FROM permissions_quota_ledger WHERE owner_id = ${env.actorId}`
    ),
  withdrawalStatus: 'immediate',
  withdraw: async ({ tx, env }) => {
    const at = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE permissions_rules SET deleted_at = ${at} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE permissions_quota_ledger SET deleted_at = ${at} WHERE owner_id = ${env.actorId}`
    );
  },
  erase: async ({ tx, env }) => {
    await tx.run(
      sql`UPDATE permissions_rules SET owner_id = NULL, settings = NULL, deleted_at = ${(env.serverNow ?? env.now)().toISOString()} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE permissions_rule_changes SET owner_id = NULL, rule_id = NULL, settings = NULL, changed_by = NULL, reason = NULL, deleted_at = ${(env.serverNow ?? env.now)().toISOString()} WHERE owner_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE permissions_rule_changes SET changed_by = NULL, reason = NULL WHERE changed_by = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE permissions_quota_ledger SET owner_id = ${null}, idempotency_key = ${null}, amount = ${null}, consumed_at = ${null} WHERE owner_id = ${env.actorId}`
    );
  },
} satisfies AccountPrivacyContribution;
