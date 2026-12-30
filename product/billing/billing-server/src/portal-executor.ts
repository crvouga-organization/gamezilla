import type { SubscriptionProviders } from '@platform/payments-shared/providers';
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
import { portalSchema } from './subscription-change-schema';

const REFUSALS = BILLING_OPERATION_REJECTIONS;

function portalOrder(
  providers: SubscriptionProviders,
  governingProvider: string | null
): readonly string[] {
  const order = [
    ...(governingProvider === null ? [] : [governingProvider]),
    providers.checkout.provider,
    ...providers.byId.keys(),
  ];
  return [...new Set(order)].filter((id) => providers.byId.has(id));
}

async function findCustomer(
  sql: SqlClient,
  providers: SubscriptionProviders,
  accountId: string
): Promise<{ readonly provider: string; readonly customerId: string } | null> {
  const governing = await new SubscriptionRepository(sql).governing(accountId);
  const links = new CustomerLinks(sql);
  for (const provider of portalOrder(providers, governing?.provider ?? null)) {
    const customerId = await links.customerOf(accountId, provider);
    if (customerId !== null) return { provider, customerId };
  }
  return null;
}

export function portalExecutor(services: BillingServices) {
  return implementMutation(openBillingPortal, {
    execute: async (ctx, { returnUrl }) => {
      const run = billingRun(services, ctx);
      const found = await findCustomer(
        run.deps.getSqlClient(),
        run.providers,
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
