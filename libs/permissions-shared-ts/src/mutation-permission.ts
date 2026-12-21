import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import type {
  MutationDb,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';

import type { AccessScope } from './access-scope';
import { decideForActor } from './decide-for-actor';
import { evaluateQuotaWithLedger } from './evaluate-quota';
import type { AppGrantKey, AppQuota } from './permission-catalog';

type MutationCtx = { readonly tx: MutationDb; readonly env: MutationEnv };

export function decideInMutation(
  ctx: MutationCtx,
  key: AppGrantKey,
  scope?: AccessScope
): Promise<Decision> {
  return new Promise<Decision>((resolve) => {
    const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
    resolve(
      decideForActor(ctx.tx, {
        identity: ctx.env,
        key,
        nowMs,
        clientAtMs: Math.min(ctx.env.now().getTime(), nowMs),
        scope,
      })
    );
  });
}

export async function requireInMutation(
  ctx: MutationCtx,
  key: AppGrantKey,
  scope?: AccessScope
): Promise<void> {
  const decision = await decideInMutation(ctx, key, scope);
  requireGrantDecision(key, decision);
}

export function requireGrantDecision(
  key: AppGrantKey,
  decision: Decision
): void {
  if (decision.allowed) return;
  throw new MutationError(
    decision.reason ?? 'not_granted',
    `Permission denied: ${key}`,
    { decision }
  );
}

export const QUOTA_NOT_CHARGED = 'quota_not_charged';

function hasChargeInLedger(
  ledger: readonly { readonly idempotency_key: unknown }[],
  keyPrefix: string
): boolean {
  return ledger.some(
    (row) =>
      typeof row.idempotency_key === 'string' &&
      row.idempotency_key.startsWith(keyPrefix)
  );
}

export async function requireChargedInMutation(
  ctx: MutationCtx,
  args: { readonly quota: AppQuota; readonly keyPrefix: string }
): Promise<void> {
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  const { decision, ledger } = await evaluateQuotaWithLedger(ctx.tx, {
    identity: ctx.env,
    quota: args.quota,
    nowMs,
    clientAtMs: Math.min(ctx.env.now().getTime(), nowMs),
    amount: 1,
  });
  if (decision.allowed && decision.limit === undefined) return;
  if (hasChargeInLedger(ledger, args.keyPrefix)) return;
  if (!decision.allowed) {
    throw new MutationError(
      decision.reason ?? 'not_granted',
      `Quota ${args.quota} denied.`,
      { decision }
    );
  }
  throw new MutationError(
    QUOTA_NOT_CHARGED,
    `Quota ${args.quota} was not charged for this result.`
  );
}
