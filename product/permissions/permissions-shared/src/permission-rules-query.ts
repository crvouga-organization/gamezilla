import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { clientConfigTopic } from '@product/app-config-shared/sync-topics';
import { type RuleRow, ruleOwnerKey } from './access-rules';
import type { AccessReader } from './read-access';

export function rulesFor(accountId: string | null) {
  return sql<RuleRow>`
    SELECT id, owner_id, settings, revision, deleted_at
    FROM permissions_rules WHERE id = ${ruleOwnerKey(null)} AND deleted_at IS NULL
    UNION ALL
    SELECT id, owner_id, settings, revision, deleted_at
    FROM permissions_rules WHERE owner_id = ${accountId} AND deleted_at IS NULL
    ORDER BY id
  `;
}

function rulesSlot(accountId: string | null) {
  return `access/${ruleOwnerKey(accountId)}`;
}

export function hasCachedAccessRules(
  db: AccessReader,
  accountId: string | null
): boolean {
  return (
    requestReadSharing.getRows(db, 'access', rulesSlot(accountId)) !== undefined
  );
}

export async function readAccessRules(
  db: AccessReader,
  accountId: string | null
): Promise<readonly RuleRow[]> {
  const rows = await requestReadSharing.shareRows(
    db,
    'access',
    rulesSlot(accountId),
    () => db.query(rulesFor(accountId))
  );
  return permissionRuleRows(rows);
}

export function permissionRuleRows(
  rows: readonly Record<string, unknown>[]
): readonly RuleRow[] {
  return rows.flatMap((row) => {
    const id = row['id'];
    const revision = Number(row['revision']);
    if (
      typeof id !== 'string' ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      return [];
    const owner = row['owner_id'];
    return [
      {
        id,
        owner_id: typeof owner === 'string' ? owner : null,
        settings: row['settings'],
        revision,
      },
    ];
  });
}

export const permissionRulesQuery = defineQuery({
  hydrates: ['permissions_rules'],
  name: 'permissionRules',
  changesWith: 'followed',
  entryChannel: (_, ctx) => [clientConfigTopic(), `user:${ctx.actorId}`],
  async run({ db, env }) {
    const account = env.isAnon ? null : env.accountId;
    return {
      permissions_rules: await db.query(sql`
        SELECT id, owner_id, settings, revision, deleted_at
        FROM permissions_rules WHERE id = ${ruleOwnerKey(null)}
        UNION ALL
        SELECT id, owner_id, settings, revision, deleted_at
        FROM permissions_rules WHERE owner_id = ${account}
        ORDER BY id
      `),
    };
  },
});
