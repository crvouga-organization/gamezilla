import { describe } from 'bun:test';
import type { ContractSituation } from '@pkgs/billing-root-shared-ts/contract-fixtures';
import { createSubscriptionProviders } from '@pkgs/billing-root-shared-ts/providers';
import type { SubscriptionBilling } from '@pkgs/billing-root-shared-ts/subscription';
import { subscriptionSource } from '@pkgs/billing-root-shared-ts/subscription-source';
import { describeAuthoritativeSourceContract } from '@pkgs/notification-adapter-shared-ts/authoritative-source-contract';

export type SubscriptionSourceContractHarness = {
  readonly billing: SubscriptionBilling;
  setSubscription(subscription: {
    readonly id: string;
    readonly customerId: string;
    readonly priceKey: string | null;
    readonly situation: ContractSituation;
  }): void;
  setUnavailable(unavailable: boolean): void;
};

async function openSource(
  open: () => Promise<SubscriptionSourceContractHarness>
) {
  const harness = await open();
  const { billing } = harness;
  const customer = async () =>
    (
      await billing.startCheckout({
        accountId: 'acct-1',
        customerId: null,
        email: 'acct-1@people.test',
        returnUrl: 'https://app.test/more/billing',
      })
    ).customerId;
  return {
    source: subscriptionSource(
      createSubscriptionProviders({
        all: [billing],
        checkout: billing.provider,
      })
    ),
    present: async () => {
      const customerId = await customer();
      harness.setSubscription({
        id: 'sub_authoritative',
        customerId,
        priceKey: 'subscription_monthly',
        situation: 'active',
      });
      return { provider: billing.provider, customerId };
    },
    absent: async () => ({
      provider: billing.provider,
      customerId: await customer(),
    }),
    setUnavailable: (unavailable: boolean) =>
      harness.setUnavailable(unavailable),
  };
}

export function describeSubscriptionSourceContract(
  name: string,
  open: () => Promise<SubscriptionSourceContractHarness>
): void {
  describe(`${name} is an authoritative subscription source`, () =>
    describeAuthoritativeSourceContract(() => openSource(open), {
      discovers: true,
    }));
}
