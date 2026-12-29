import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  type MutationDb,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { MEMBERSHIP_RULES_ACTIVE } from '@product/app-config-shared/client-config-keys';
import * as z from 'zod';
import { ACCESS_SOURCES } from './access-facts';
import { ruleOwnerKey } from './membership-rules';
import { requireInMutation } from './mutation-permission';
import { ACTION, LIMIT, PERMISSION } from './permission-catalog';

const expiry = z.number().int().min(1).optional();
const switchRule = z.strictObject({ value: z.boolean(), expiresAtMs: expiry });
const capRule = z.strictObject({
  value: z.number().int().min(0).max(2147483647).nullable(),
  expiresAtMs: expiry,
});

export const membershipRulesSchema = z.strictObject({
  [PERMISSION.profileShowMembershipBadge]: switchRule.optional(),
  [PERMISSION.profileApplyTheme]: switchRule.optional(),
  [PERMISSION.spacesApplyTheme]: switchRule.optional(),
  [PERMISSION.billingSubscribe]: switchRule.optional(),
  [LIMIT.hostedSpaces]: capRule.optional(),
  [ACTION.matchedGameStart]: capRule.optional(),
  [ACTION.onlineGameStart]: capRule.optional(),
  [ACTION.puzzlePlayStart]: capRule.optional(),
  [ACTION.puzzleRatedSolve]: capRule.optional(),
  [ACTION.puzzleHintUse]: capRule.optional(),
});

export type MembershipRules = z.infer<typeof membershipRulesSchema>;
export function parseRules(value: unknown): MembershipRules {
  return membershipRulesSchema.parse(
    typeof value === 'string' ? JSON.parse(value) : value
  );
}

const target = z.strictObject({
  accountId: z.string().trim().min(1).max(128).nullable(),
});
const revision = z.number().int().nonnegative();
export const membershipRulePreview = defineQuery({
  name: 'membershipRulePreview',
  entryChannel: false,
  sources: [
    ...ACCESS_SOURCES,
    'permissions_rule_changes',
    'permissions_quota_ledger',
    'spaces',
    'chess_multiplayer_games',
  ],
  params: target,
  sampleParams: { accountId: null },
  staleAfterMs: 15_000,
  result: z.object({
    revision,
    settings: membershipRulesSchema,
    decisions: z.array(
      z.object({
        action: membershipRulesSchema.keyof(),
        allowed: z.boolean(),
        reason: z.string().optional(),
        policyVersion: z.string(),
        source: z.enum(['default', 'global', 'account']),
        revision: revision.optional(),
        expiresAtMs: z.number().optional(),
        limit: z.number().optional(),
        remaining: z.number().optional(),
      })
    ),
    history: z
      .array(
        z.object({
          revision,
          reason: z.string(),
          changedBy: z.string(),
          createdAt: z.string(),
        })
      )
      .max(20),
  }),
});

async function previousRules(db: MutationDb, id: string, restore: number) {
  if (restore === 0) return {};
  const [row] = await db.query(sql<{ settings: unknown }>`
    SELECT settings FROM permissions_rule_changes
    WHERE rule_id = ${id} AND revision = ${restore} AND deleted_at IS NULL
  `);
  if (!row)
    throw new MutationError(
      'RULE_REVISION_MISSING',
      'Unknown membership settings revision.'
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

export const publishMembershipRules = defineMutation({
  name: 'publishMembershipRules',
  requiresOnline: true,
  pendingUx: 'pending',
  args: target.extend({
    expectedRevision: revision,
    reason: z.string().trim().min(1).max(240),
    change: z.union([
      z.strictObject({ rules: membershipRulesSchema }),
      z.strictObject({ restoreRevision: revision }),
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
        'Membership settings changed. Refresh and review again.'
      );
    }
    await tx.run(sql`
      INSERT INTO permissions_rule_changes (owner_id, rule_id, settings, revision, changed_by, reason)
      VALUES (${accountId}, ${id}, ${settings}, ${next}, ${env.accountId}, ${reason})
    `);
    await tx.run(sql`
      INSERT INTO client_config (id, value) VALUES (${MEMBERSHIP_RULES_ACTIVE}, ${'true'})
      ON CONFLICT (id) DO NOTHING
    `);
  },
});
