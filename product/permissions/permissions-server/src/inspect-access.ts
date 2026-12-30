import {
  type Decision,
  decideLimit,
  decideQuota,
  quotaWindowOf,
} from '@platform/policy-shared/decision';
import { policyAt } from '@platform/policy-shared/policy';
import { resolveSubject } from '@platform/policy-shared/resolve';
import sql from '@platform/sql-shared/sql';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import {
  type RuleRow,
  ruleOwnerKey,
} from '@product/permissions-shared/access-rules';
import { decideGrant } from '@product/permissions-shared/decide-for-actor';
import { readQuotaLedgerRows } from '@product/permissions-shared/evaluate-quota';
import {
  sqlWindowStartIso,
  unitsSince,
} from '@product/permissions-shared/ledger-time';
import {
  type AccessRules,
  parseRules,
} from '@product/permissions-shared/manage-access-rules';
import {
  begunGamesSql,
  decideMatchedGameAllowance,
} from '@product/permissions-shared/matched-game-allowance';
import {
  ACTION,
  LEDGER_QUOTA_ACTIONS,
  LIMIT,
  OFFER_BENEFITS,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { readAccessRules } from '@product/permissions-shared/permission-rules-query';
import {
  type AccessReader,
  readAccess,
  readPermissionPolicy,
} from '@product/permissions-shared/read-access';

type Action = keyof AccessRules;
const FEATURES = [...OFFER_BENEFITS, PERMISSION.billingSubscribe] as const;

function ruleSource(
  rows: readonly RuleRow[],
  nowMs: number,
  defaults: ReadonlySet<Action>
) {
  const own = rows.find((row) => row.id !== ruleOwnerKey(null));
  const global = rows.find((row) => row.id === ruleOwnerKey(null));
  const ordered = [own, global].flatMap((row) =>
    row
      ? [
          {
            revision: row.revision,
            settings: parseRules(row.settings),
            source:
              row.id === ruleOwnerKey(null)
                ? ('global' as const)
                : ('account' as const),
          },
        ]
      : []
  );
  return (action: Action, allowed: boolean) => {
    if (allowed && defaults.has(action)) return { source: 'default' as const };
    for (const row of ordered) {
      const rule = row.settings[action];
      if (
        !rule ||
        (rule.expiresAtMs !== undefined && rule.expiresAtMs <= nowMs)
      )
        continue;
      return {
        source: row.source,
        revision: row.revision,
        expiresAtMs: rule.expiresAtMs,
      };
    }
    return { source: 'default' as const };
  };
}

async function inspection(db: AccessReader, actorId: string, nowMs: number) {
  const { policy: root, facts } = await readAccess(
    db,
    accountAccessIdentity(actorId),
    nowMs
  );
  const policy = policyAt(root, nowMs);
  const subject = resolveSubject(policy, facts);
  const rows = await readAccessRules(db, actorId);
  const base = policyAt(await readPermissionPolicy(db), nowMs);
  const defaults = new Set<Action>(
    OFFER_BENEFITS.filter(
      (key) =>
        decideGrant({
          policy: base,
          actorId,
          facts,
          key,
          scope:
            key === PERMISSION.spacesApplyTheme
              ? { spacePresence: 'host' }
              : { person: { relation: 'self' } },
        }).allowed
    )
  );
  const source = ruleSource(rows, nowMs, defaults);
  const explain = (action: Action, decision: Decision) => {
    const { allowed, reason, policyVersion, limit, remaining } = decision;
    return {
      action,
      allowed,
      reason,
      policyVersion,
      limit,
      remaining:
        remaining === undefined ? undefined : remaining + Number(allowed),
      ...source(action, allowed),
    };
  };
  return { db, actorId, nowMs, policy, facts, subject, explain };
}

type Context = Awaited<ReturnType<typeof inspection>>;

async function hosting({ db, actorId, policy, subject, explain }: Context) {
  const key = LIMIT.hostedSpaces;
  const initial = decideLimit(policy, subject, key, 0);
  if (initial.limit === undefined) return explain(key, initial);
  const [row] = await db.query(sql<{ hosted: number | string }>`
    SELECT COUNT(*) AS hosted FROM spaces
    WHERE stopped_at IS NULL AND ended_at IS NULL AND deleted_at IS NULL
      AND (host_member_id = ${actorId} OR host_account_id = ${actorId})
  `);
  return explain(
    key,
    decideLimit(policy, subject, key, Number(row?.['hosted']))
  );
}

async function matches({
  db,
  actorId,
  policy,
  subject,
  nowMs,
  explain,
}: Context) {
  const key = ACTION.matchedGameStart;
  const window = quotaWindowOf(policy, subject, key, { nowMs });
  if (!window)
    return explain(key, decideQuota(policy, subject, key, { used: 0, nowMs }));
  const start = sqlWindowStartIso(window.startMs);
  const games = await db.query(begunGamesSql(actorId, start));
  return explain(
    key,
    decideMatchedGameAllowance(policy, subject, {
      startedAt: games.map((row) => row['created_at']),
      nowMs,
    })
  );
}

async function daily(
  ctx: Context,
  quota: (typeof LEDGER_QUOTA_ACTIONS)[number]
) {
  const { db, actorId, policy, subject, nowMs, explain } = ctx;
  const window = quotaWindowOf(policy, subject, quota, { nowMs });
  const used = window
    ? unitsSince(
        await readQuotaLedgerRows(db, {
          ownerId: actorId,
          quota,
          windowStartIso: sqlWindowStartIso(window.startMs),
        }),
        window.startMs
      )
    : 0;
  return explain(quota, decideQuota(policy, subject, quota, { used, nowMs }));
}

export async function inspectAccess(
  db: AccessReader,
  actorId: string,
  nowMs: number
) {
  const ctx = await inspection(db, actorId, nowMs);
  const decisions = FEATURES.map((key) =>
    ctx.explain(
      key,
      decideGrant({
        actorId,
        key,
        policy: ctx.policy,
        facts: ctx.facts,
        scope:
          key === PERMISSION.spacesApplyTheme
            ? { spacePresence: 'host', spaceInControl: true }
            : { person: { relation: 'self' } },
      })
    )
  );
  decisions.push(await hosting(ctx), await matches(ctx));
  for (const quota of LEDGER_QUOTA_ACTIONS)
    decisions.push(await daily(ctx, quota));
  return decisions;
}
