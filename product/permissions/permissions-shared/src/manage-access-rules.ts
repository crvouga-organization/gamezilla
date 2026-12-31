import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationDb,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { ACCESS_RULES_ACTIVE } from '@product/app-config-shared/client-config-keys';
import { followableId } from '@product/app-module-shared/followable-id';
import * as z from 'zod';
import { ruleOwnerKey } from './access-rules';
import { requireInMutation } from './mutation-permission';
import { PERMISSION } from './permission-catalog';
import {
  accessRuleRevision,
  accessRulesSchema,
  accessRuleTarget,
  parseRules,
} from './queries';

async function previousRules(db: MutationDb, id: string, restore: number) {
  if (restore === 0) return {};
  const [row] = await db.query(sql<{ settings: unknown }>`
    SELECT settings FROM permissions_rule_changes
    WHERE rule_id = ${id} AND revision = ${restore} AND deleted_at IS NULL
  `);
  if (!row)
    throw new MutationError(
      'RULE_REVISION_MISSING',
      'Unknown access settings revision.'
    );
  return parseRules(row.settings);
}

function createSettings(
  tx: MutationDb,
  accountId: string | null,
  settings: string,
  createId: () => string
) {
  if (accountId === null) {
    return tx.run(sql`
      INSERT INTO permissions_rules (id, settings, revision)
      VALUES (${ruleOwnerKey(null)}, ${settings}, 1)
      ON CONFLICT (id) DO NOTHING
    `);
  }
  return tx.run(sql`
    INSERT INTO permissions_rules (id, owner_id, settings, revision)
    VALUES (${createId()}, ${accountId}, ${settings}, 1)
    ON CONFLICT (owner_id) DO NOTHING
  `);
}

export const publishAccessRules = defineMutation({
  name: 'publishAccessRules',
  requiresOnline: true,
  pendingUx: 'pending',
  args: accessRuleTarget.extend({
    accountId: z.string().trim().pipe(followableId).nullable(),
    expectedRevision: accessRuleRevision,
    reason: z.string().trim().min(1).max(240),
    change: z.union([
      z.strictObject({ rules: accessRulesSchema }),
      z.strictObject({ restoreRevision: accessRuleRevision }),
    ]),
  }),
  async run(ctx, { accountId, expectedRevision, change, reason }) {
    const { tx, env } = ctx;
    if (!env.serverNow) return;
    await requireInMutation(ctx, PERMISSION.adminAccess);
    if (env.synthetic || !env.accountId || env.isAnon) {
      throw new MutationError('not_granted', 'Administrator account required.');
    }
    const id = ruleOwnerKey(accountId);
    const rules =
      'rules' in change
        ? change.rules
        : await previousRules(tx, id, change.restoreRevision);
    const settings = JSON.stringify(rules);
    const next = expectedRevision + 1;
    const result =
      expectedRevision === 0
        ? await createSettings(tx, accountId, settings, env.createId)
        : await tx.run(sql`
          UPDATE permissions_rules SET settings = ${settings}, revision = ${next}
          WHERE (id = ${accountId === null ? id : null} OR owner_id = ${accountId}) AND revision = ${expectedRevision} AND deleted_at IS NULL
        `);
    if (result.changes !== 1) {
      throw new MutationError(
        'RULE_REVISION_CHANGED',
        'Access settings changed. Refresh and review again.'
      );
    }
    await tx.run(sql`
      INSERT INTO permissions_rule_changes (owner_id, rule_id, settings, revision, changed_by, reason)
      VALUES (${accountId}, ${id}, ${settings}, ${next}, ${env.accountId}, ${reason})
    `);
    await tx.run(sql`
      INSERT INTO client_config (id, value) VALUES (${ACCESS_RULES_ACTIVE}, ${'true'})
      ON CONFLICT (id) DO NOTHING
    `);
  },
});
