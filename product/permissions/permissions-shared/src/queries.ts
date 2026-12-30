import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import * as z from 'zod';
import { ACCESS_SOURCES } from './access-facts';
import { ACTION, LIMIT, PERMISSION } from './permission-catalog';
import { permissionRulesQuery } from './permission-rules-query';

export const PERMISSION_QUOTA_LEDGER_LIMIT = 5000;

export const permissionQuotaLedgerQuery = defineQuery({
  hydrates: ['permissions_quota_ledger'],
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

const expiry = z.number().int().min(1).optional();
const switchRule = z.strictObject({ value: z.boolean(), expiresAtMs: expiry });
const capRule = z.strictObject({
  value: z.number().int().min(0).max(2147483647).nullable(),
  expiresAtMs: expiry,
});

export const accessRulesSchema = z.strictObject({
  [PERMISSION.profileShowBadge]: switchRule.optional(),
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

export type AccessRules = z.infer<typeof accessRulesSchema>;
export function parseRules(value: unknown): AccessRules {
  return accessRulesSchema.parse(
    typeof value === 'string' ? JSON.parse(value) : value
  );
}

export const accessRuleTarget = z.strictObject({
  accountId: z.string().trim().min(1).max(128).nullable(),
});
export const accessRuleRevision = z.number().int().nonnegative();
export const accessRulePreview = defineQuery({
  name: 'accessRulePreview',
  entryChannel: false,
  sources: [
    ...ACCESS_SOURCES,
    'permissions_rule_changes',
    'permissions_quota_ledger',
    'spaces',
    'chess_multiplayer_games',
  ],
  params: accessRuleTarget,
  sampleParams: { accountId: null },
  staleAfterMs: 15_000,
  result: z.object({
    revision: accessRuleRevision,
    settings: accessRulesSchema,
    decisions: z.array(
      z.object({
        action: accessRulesSchema.keyof(),
        allowed: z.boolean(),
        reason: z.string().optional(),
        policyVersion: z.string(),
        source: z.enum(['default', 'global', 'account']),
        revision: accessRuleRevision.optional(),
        expiresAtMs: z.number().optional(),
        limit: z.number().optional(),
        remaining: z.number().optional(),
      })
    ),
    history: z
      .array(
        z.object({
          revision: accessRuleRevision,
          reason: z.string(),
          changedBy: z.string(),
          createdAt: z.string(),
        })
      )
      .max(20),
  }),
});

export const PERMISSIONS_QUERIES = [
  permissionQuotaLedgerQuery,
  permissionRulesQuery,
  accessRulePreview,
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
