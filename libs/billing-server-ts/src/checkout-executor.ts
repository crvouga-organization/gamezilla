import { ExternalAccountRepository } from '@libs/auth-shared-ts/external-account-repository';
import {
  BILLING_OPERATION_REJECTIONS,
  startCheckout,
} from '@libs/billing-shared-ts/billing-operations';
import { recordPendingCheckout } from '@libs/billing-shared-ts/checkout-settlement';
import { CustomerLinks } from '@libs/billing-shared-ts/customer-links';
import { PLUS_MEMBERSHIP_OFFER } from '@libs/billing-shared-ts/plus-membership-offer';
import { decideForActor } from '@libs/permissions-shared-ts/decide-for-actor';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type {
  MembershipBilling,
  StartCheckoutInput,
  StartCheckoutResult,
} from '@pkgs/billing-root-shared-ts/membership';
import { BILLING_LIFECYCLE_METRICS } from '@pkgs/observability-root-shared-ts/billing-metrics';
import { createMetric } from '@pkgs/observability-root-shared-ts/metric-contract';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { ExecuteCtx } from '@pkgs/sync-engine-results-shared-ts/mutation-executor';
import { requireAction } from '@pkgs/sync-engine-results-shared-ts/mutation-executor';
import { implementMutation } from '@pkgs/sync-engine-server-ts/implement-mutation';
import { rejectOperation } from '@pkgs/sync-engine-server-ts/operation-errors';
import {
  applyCurrentMembership,
  transactWith,
} from './apply-membership-change';
import type { BillingRun, BillingServices } from './billing-execution';
import {
  billingRun,
  providerReading,
  providerStep,
  refuse,
} from './billing-execution';
import {
  nullableChangeSchema,
  startCheckoutResultSchema,
} from './membership-change-schema';

const REFUSALS = BILLING_OPERATION_REJECTIONS;
const SWITCHABLE_PRICE_KEYS: ReadonlySet<string> = new Set(
  PLUS_MEMBERSHIP_OFFER.switchablePriceKeys
);

function resolvePriceKey(priceKey: string | undefined): string {
  if (priceKey === undefined) return PLUS_MEMBERSHIP_OFFER.defaultPriceKey;
  if (!SWITCHABLE_PRICE_KEYS.has(priceKey))
    throw rejectOperation(
      'invalid_price_key',
      'Requested billing plan is not available.'
    );
  return priceKey;
}

async function isTrialEligible(
  db: SqlClient,
  accountId: string
): Promise<boolean> {
  const [subscriptions, payments] = await Promise.all([
    db.query(sql<{ readonly found: number }>`
      SELECT 1 AS found FROM billing_subscriptions
      WHERE account_id = ${accountId}
      LIMIT 1
    `),
    db.query(sql<{ readonly found: number }>`
      SELECT 1 AS found FROM billing_payment_evidence
      WHERE account_id = ${accountId}
      LIMIT 1
    `),
  ]);
  return subscriptions.length === 0 && payments.length === 0;
}

async function projectLiveMembership(
  run: BillingRun,
  at: MembershipBilling,
  checkout: Extract<StartCheckoutResult, { kind: 'live_membership' }>,
  readAtMs: number
): Promise<never> {
  const { change } = checkout;
  if (
    change.provider === at.provider &&
    change.customerId === checkout.customerId &&
    (await applyCurrentMembership({
      transact: transactWith(run.deps.getSqlClient()),
      clock: run.deps.clock,
      accountId: run.accountId,
      change,
      readAtMs,
      read: () => at.readMembership(change.subscriptionId),
    }))
  )
    await run.deps.notifyUser(run.accountId, 'billing:membership', [
      'billing_subscriptions',
    ]);
  throw refuse(
    REFUSALS.membershipPending,
    'A membership payment is still being confirmed.'
  );
}

async function settleOtherProviders(
  run: BillingRun,
  checkoutProvider: MembershipBilling
): Promise<void> {
  const links = new CustomerLinks(run.deps.getSqlClient());
  for (const other of run.providers.byId.values()) {
    if (other.provider === checkoutProvider.provider) continue;
    const customerId = await links.customerOf(run.accountId, other.provider);
    if (customerId === null) continue;
    const closed = await providerReading(run, {
      key: `close:${other.provider}`,
      provider: other.provider,
      result: nullableChangeSchema,
      call: () => other.closeCheckouts(customerId),
    });
    if (closed.value !== null)
      await projectLiveMembership(
        run,
        other,
        {
          kind: 'live_membership',
          customerId,
          change: closed.value,
        },
        closed.readAtMs
      );
  }
}

async function linkFirstCustomer(
  run: BillingRun,
  provider: MembershipBilling,
  input: StartCheckoutInput,
  started: StartCheckoutResult
): Promise<StartCheckoutResult> {
  const outcome = await run.deps.getSqlClient().transaction((tx) =>
    new CustomerLinks(tx).link({
      accountId: input.accountId,
      provider: provider.provider,
      customerId: started.customerId,
      now: () => run.deps.clock.now(),
      createId: run.deps.createId,
    })
  );
  if (outcome.kind === 'taken')
    throw refuse(
      REFUSALS.customerTaken,
      'Billing customer belongs to another account.'
    );
  if (outcome.kind === 'already')
    return providerStep(run, {
      key: 'checkout:restart',
      provider: provider.provider,
      result: startCheckoutResultSchema,
      call: () =>
        provider.startCheckout({ ...input, customerId: outcome.customerId }),
    });
  await run.deps.notifyUser(input.accountId, 'billing:customer', [
    'auth_external_accounts',
  ]);
  return started;
}

type CheckoutRequestArgs = {
  readonly returnUrl: string;
  readonly priceKey: string;
  readonly currency?: string | undefined;
  readonly promotionCode?: string | undefined;
};

async function checkoutInput(
  run: BillingRun,
  provider: MembershipBilling,
  args: CheckoutRequestArgs
): Promise<StartCheckoutInput & { readonly existing: string | null }> {
  const db = run.deps.getSqlClient();
  const [existing, email, trialEligible] = await Promise.all([
    new CustomerLinks(db).customerOf(run.accountId, provider.provider),
    new ExternalAccountRepository(db).readAccountEmail(run.accountId),
    isTrialEligible(db, run.accountId),
  ]);
  return {
    accountId: run.accountId,
    customerId: existing,
    existing,
    email,
    returnUrl: args.returnUrl,
    priceKey: args.priceKey,
    trialEligible,
    ...(args.currency === undefined ? {} : { currency: args.currency }),
    ...(args.promotionCode === undefined
      ? {}
      : { promotionCode: args.promotionCode }),
  };
}

async function refuseUnlessSubscribable(
  run: BillingRun,
  ctx: ExecuteCtx
): Promise<void> {
  const nowMs = run.deps.clock.now();
  const decision = await decideForActor(ctx.sql, {
    identity: ctx.env,
    key: PERMISSION.billingSubscribe,
    nowMs,
    clientAtMs: nowMs,
  });
  if (!decision.allowed)
    throw refuse(
      REFUSALS.hasMembership,
      'This account already has a membership.'
    );
}

export function checkoutExecutor(services: BillingServices) {
  return implementMutation(startCheckout, {
    execute: async (ctx, args) => {
      const run = billingRun(services, ctx);
      const priceKey = resolvePriceKey(args.priceKey);
      await refuseUnlessSubscribable(run, ctx);
      const provider = run.providers.checkout;
      await settleOtherProviders(run, provider);
      const { existing, ...input } = await checkoutInput(run, provider, {
        returnUrl: args.returnUrl,
        priceKey,
        currency: args.currency,
        promotionCode: args.promotionCode,
      });
      const reading = await providerReading(run, {
        key: 'checkout:start',
        provider: provider.provider,
        result: startCheckoutResultSchema,
        call: () => provider.startCheckout(input),
      });
      const started = reading.value;
      const checkout =
        existing === null
          ? await linkFirstCustomer(run, provider, input, started)
          : started;
      if (checkout.kind === 'live_membership')
        return projectLiveMembership(run, provider, checkout, reading.readAtMs);
      if (checkout.url.length === 0)
        throw refuse(REFUSALS.providerNoUrl, 'Billing checkout URL missing.');
      const startedAtMs = run.deps.clock.now();
      await ctx.sql.transaction((tx) =>
        recordPendingCheckout(
          tx,
          {
            provider: provider.provider,
            accountId: run.accountId,
            customerId: checkout.customerId,
            startedAtMs,
          },
          { stage: 'grace', nowMs: startedAtMs }
        )
      );
      createMetric(BILLING_LIFECYCLE_METRICS.checkoutStarted)(1, {});
      return requireAction(
        { provider: provider.provider },
        { url: checkout.url }
      );
    },
  });
}
