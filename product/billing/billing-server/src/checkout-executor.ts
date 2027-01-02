import { BILLING_LIFECYCLE_METRICS } from '@platform/observability-shared/billing-metrics';
import { createMetric } from '@platform/observability-shared/metric-contract';
import type {
  StartCheckoutInput,
  StartCheckoutResult,
  SubscriptionBilling,
} from '@platform/payments-shared/subscription';
import type { ExecuteCtx } from '@platform/sync-engine-results-shared/mutation-executor';
import { requireAction } from '@platform/sync-engine-results-shared/mutation-executor';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import { rejectOperation } from '@platform/sync-engine-server/operation-errors';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import {
  BILLING_OPERATION_REJECTIONS,
  startCheckout,
} from '@product/billing-shared/billing-operations';
import { recordPendingCheckout } from '@product/billing-shared/checkout-settlement';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { decideForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { applyCurrentSubscription } from './apply-subscription-change';
import {
  CUSTOMER_TABLES,
  customerChange,
  NO_CHANGE,
  SUBSCRIPTION_TABLES,
  transactWith,
} from './billing-changes';
import type { BillingRun, BillingServices } from './billing-execution';
import {
  billingRun,
  providerReading,
  providerStep,
  refuse,
} from './billing-execution';
import {
  actorMayUseTestBillingProvider,
  isProviderAllowedForStandardActor,
  isProviderAllowedForSyntheticActor,
  selectCheckoutProvider,
} from './resolve-billing-provider';
import {
  nullableChangeSchema,
  startCheckoutResultSchema,
} from './subscription-change-schema';
import { isTrialEligible } from './trial-eligibility';

const REFUSALS = BILLING_OPERATION_REJECTIONS;
const SWITCHABLE_PRICE_KEYS: ReadonlySet<string> = new Set(
  SUBSCRIPTION_OFFER.switchablePriceKeys
);

function resolvePriceKey(priceKey: string | undefined): string {
  if (priceKey === undefined) return SUBSCRIPTION_OFFER.defaultPriceKey;
  if (!SWITCHABLE_PRICE_KEYS.has(priceKey))
    throw rejectOperation(
      'invalid_price_key',
      'Requested billing interval is not available.'
    );
  return priceKey;
}

async function projectLiveSubscription(
  run: BillingRun,
  at: SubscriptionBilling,
  checkout: Extract<StartCheckoutResult, { kind: 'live_subscription' }>,
  readAtMs: number
): Promise<never> {
  const { change } = checkout;
  if (
    change.provider === at.provider &&
    change.customerId === checkout.customerId &&
    (await applyCurrentSubscription({
      transact: transactWith(run.deps.getSqlClient(), () =>
        run.deps.clock.now()
      ),
      clock: run.deps.clock,
      accountId: run.accountId,
      change,
      readAtMs,
      read: () => at.readSubscription(change.subscriptionId),
    }))
  )
    await run.deps.notifyUser(
      run.accountId,
      'billing:subscription',
      SUBSCRIPTION_TABLES
    );
  throw refuse(
    REFUSALS.subscriptionPending,
    'A subscription payment is still being confirmed.'
  );
}

async function settleOtherProviders(
  run: BillingRun,
  checkoutProvider: SubscriptionBilling,
  useTestProvider: boolean
): Promise<void> {
  const links = new CustomerLinks(run.deps.getSqlClient());
  const checkAllowed = useTestProvider
    ? isProviderAllowedForSyntheticActor
    : isProviderAllowedForStandardActor;
  for (const other of run.providers.byId.values()) {
    if (other.provider === checkoutProvider.provider) continue;
    if (!checkAllowed(run.providers, other.provider)) continue;
    const customerId = await links.customerOf(run.accountId, other.provider);
    if (customerId === null) continue;
    const closed = await providerReading(run, {
      key: `close:${other.provider}`,
      provider: other.provider,
      result: nullableChangeSchema,
      call: () => other.closeCheckouts(customerId),
    });
    if (closed.value !== null)
      await projectLiveSubscription(
        run,
        other,
        {
          kind: 'live_subscription',
          customerId,
          change: closed.value,
        },
        closed.readAtMs
      );
  }
}

async function linkFirstCustomer(
  run: BillingRun,
  provider: SubscriptionBilling,
  input: StartCheckoutInput,
  started: StartCheckoutResult
): Promise<StartCheckoutResult> {
  const now = () => run.deps.clock.now();
  const outcome = await transactWith(run.deps.getSqlClient(), now)(
    (tx) =>
      new CustomerLinks(tx).link({
        accountId: input.accountId,
        provider: provider.provider,
        customerId: started.customerId,
        now,
        createId: run.deps.createId,
      }),
    ({ kind }) =>
      kind === 'linked' ? customerChange(input.accountId) : NO_CHANGE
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
  await run.deps.notifyUser(
    input.accountId,
    'billing:customer',
    CUSTOMER_TABLES
  );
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
  provider: SubscriptionBilling,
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
  if (decision.reason === 'restricted')
    throw rejectOperation(
      decision.reason,
      'New subscriptions are unavailable.'
    );
  if (!decision.allowed)
    throw refuse(
      REFUSALS.hasSubscription,
      'This account already has a subscription.'
    );
}

export function checkoutExecutor(services: BillingServices) {
  return implementMutation(startCheckout, {
    execute: async (ctx, args) => {
      const run = billingRun(services, ctx);
      const priceKey = resolvePriceKey(args.priceKey);
      await refuseUnlessSubscribable(run, ctx);
      const useTestProvider = await actorMayUseTestBillingProvider(run, ctx);
      const provider = await selectCheckoutProvider(run, ctx);
      await settleOtherProviders(run, provider, useTestProvider);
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
      if (checkout.kind === 'live_subscription')
        return projectLiveSubscription(
          run,
          provider,
          checkout,
          reading.readAtMs
        );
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
            operationId: ctx.operation.id,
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
