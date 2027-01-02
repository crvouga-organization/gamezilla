import {
  isTestSubscriptionProvider,
  type SubscriptionProviders,
} from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { ExecuteCtx } from '@platform/sync-engine-results-shared/mutation-executor';
import { BILLING_OPERATION_REJECTIONS } from '@product/billing-shared/billing-operations';
import { decideForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { AccessIdentity } from '@product/permissions-shared/read-access';
import type { BillingRun } from './billing-execution';
import { refuse } from './billing-execution';

const REFUSALS = BILLING_OPERATION_REJECTIONS;

async function isStoredSyntheticAccount(
  db: SqlClient,
  accountId: string
): Promise<boolean> {
  try {
    const rows = await db.query(sql<{ synthetic_at: string | Date | null }>`
      SELECT synthetic_at
      FROM auth_users
      WHERE id = ${accountId} AND deleted_at IS NULL
      LIMIT 1
    `);
    const syntheticAt = rows[0]?.synthetic_at;
    return syntheticAt !== null && syntheticAt !== undefined;
  } catch {
    return false;
  }
}

export async function resolveBillingAccessIdentity(
  ctx: ExecuteCtx
): Promise<AccessIdentity> {
  if (ctx.env.synthetic !== undefined) return ctx.env;
  if (ctx.env.isAnon || ctx.env.accountId === null) return ctx.env;
  const synthetic = await isStoredSyntheticAccount(ctx.sql, ctx.env.accountId);
  return { ...ctx.env, synthetic };
}

export async function actorMayUseTestBillingProvider(
  run: BillingRun,
  ctx: ExecuteCtx
): Promise<boolean> {
  const nowMs = run.deps.clock.now();
  const identity = await resolveBillingAccessIdentity(ctx);
  const decision = await decideForActor(ctx.sql, {
    identity,
    key: PERMISSION.billingUseTestProvider,
    nowMs,
    clientAtMs: nowMs,
  });
  return decision.allowed;
}

export async function selectCheckoutProvider(
  run: BillingRun,
  ctx: ExecuteCtx
): Promise<SubscriptionBilling> {
  const useTest = await actorMayUseTestBillingProvider(run, ctx);
  if (useTest) {
    if (run.providers.testCheckout !== undefined) {
      return run.providers.testCheckout;
    }
    if (run.providers.requireTestCheckoutForSynthetic === true) {
      throw refuse(
        REFUSALS.providerUnavailable,
        'The test billing provider is unavailable.'
      );
    }
  }
  return run.providers.checkout;
}

export function isProviderAllowedForSyntheticActor(
  providers: SubscriptionProviders,
  providerId: string
): boolean {
  if (providers.requireTestCheckoutForSynthetic === true) {
    return isTestSubscriptionProvider(providers, providerId);
  }
  return true;
}

export function isProviderAllowedForStandardActor(
  providers: SubscriptionProviders,
  providerId: string
): boolean {
  return !isTestSubscriptionProvider(providers, providerId);
}

export async function selectReturnProvider(
  run: BillingRun,
  ctx: ExecuteCtx,
  requestedProvider: string | undefined
): Promise<SubscriptionBilling | undefined> {
  const useTest = await actorMayUseTestBillingProvider(run, ctx);
  if (requestedProvider === undefined) {
    if (useTest) {
      if (run.providers.testCheckout !== undefined) {
        return run.providers.testCheckout;
      }
      if (run.providers.requireTestCheckoutForSynthetic === true) {
        return undefined;
      }
    }
    return run.providers.checkout;
  }
  const allowed = useTest
    ? isProviderAllowedForSyntheticActor(run.providers, requestedProvider)
    : isProviderAllowedForStandardActor(run.providers, requestedProvider);
  if (!allowed) return undefined;
  return run.providers.byId.get(requestedProvider);
}

export async function eligibleProvidersForActor(
  run: BillingRun,
  ctx: ExecuteCtx
): Promise<{
  readonly preferred: SubscriptionBilling | undefined;
  readonly allowed: readonly SubscriptionBilling[];
}> {
  const useTest = await actorMayUseTestBillingProvider(run, ctx);
  const check = useTest
    ? isProviderAllowedForSyntheticActor
    : isProviderAllowedForStandardActor;
  const allowed = [...run.providers.byId.values()].filter((candidate) =>
    check(run.providers, candidate.provider)
  );
  const preferred = useTest
    ? (run.providers.testCheckout ??
      (run.providers.requireTestCheckoutForSynthetic === true
        ? undefined
        : run.providers.checkout))
    : run.providers.checkout;
  return { preferred, allowed };
}
