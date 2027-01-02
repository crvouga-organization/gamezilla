import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { requireAction } from '@platform/sync-engine-results-shared/mutation-executor';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import {
  BILLING_OPERATION_REJECTIONS,
  openBillingPortal,
} from '@product/billing-shared/billing-operations';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import { SubscriptionRepository } from '@product/billing-shared/subscription-repository';
import type { BillingServices } from './billing-execution';
import { billingRun, providerStep, refuse } from './billing-execution';
import { eligibleProvidersForActor } from './resolve-billing-provider';
import { portalSchema } from './subscription-change-schema';

const REFUSALS = BILLING_OPERATION_REJECTIONS;

function portalOrder(
  allowed: readonly SubscriptionBilling[],
  preferred: SubscriptionBilling | undefined,
  governingProvider: string | null
): readonly string[] {
  const allowedIds = new Set(allowed.map((provider) => provider.provider));
  const order = [
    ...(governingProvider === null ? [] : [governingProvider]),
    ...(preferred === undefined ? [] : [preferred.provider]),
    ...allowedIds,
  ];
  return [...new Set(order)].filter((id) => allowedIds.has(id));
}

async function findCustomer(
  sql: SqlClient,
  eligible: {
    readonly preferred: SubscriptionBilling | undefined;
    readonly allowed: readonly SubscriptionBilling[];
  },
  accountId: string
): Promise<{ readonly provider: string; readonly customerId: string } | null> {
  const governing = await new SubscriptionRepository(sql).governing(accountId);
  const links = new CustomerLinks(sql);
  for (const provider of portalOrder(
    eligible.allowed,
    eligible.preferred,
    governing?.provider ?? null
  )) {
    const customerId = await links.customerOf(accountId, provider);
    if (customerId !== null) return { provider, customerId };
  }
  return null;
}

export function portalExecutor(services: BillingServices) {
  return implementMutation(openBillingPortal, {
    execute: async (ctx, { returnUrl }) => {
      const run = billingRun(services, ctx);
      const eligible = await eligibleProvidersForActor(run, ctx);
      const found = await findCustomer(
        run.deps.getSqlClient(),
        eligible,
        run.accountId
      );
      const billing =
        found === null ? undefined : run.providers.byId.get(found.provider);
      if (found === null || billing === undefined)
        throw refuse(
          REFUSALS.noCustomer,
          'No billing customer for this account.'
        );
      const portal = await providerStep(run, {
        key: 'portal:open',
        provider: billing.provider,
        result: portalSchema,
        call: () =>
          billing.openPortal({
            accountId: run.accountId,
            customerId: found.customerId,
            returnUrl,
          }),
      });
      if (portal.url.length === 0)
        throw refuse(REFUSALS.providerNoUrl, 'Billing portal URL missing.');
      return requireAction({ provider: billing.provider }, { url: portal.url });
    },
  });
}
