import { describe } from 'bun:test';
import type { ContractSituation } from '@platform/billing-shared/contract-fixtures';
import type { MembershipBilling } from '@platform/billing-shared/membership';
import { membershipSource } from '@platform/billing-shared/membership-source';
import { createMembershipProviders } from '@platform/billing-shared/providers';
import { describeAuthoritativeSourceContract } from '@platform/notification-adapter-shared/authoritative-source-contract';

export type MembershipSourceContractHarness = {
  readonly billing: MembershipBilling;
  setSubscription(subscription: {
    readonly id: string;
    readonly customerId: string;
    readonly priceKey: string | null;
    readonly situation: ContractSituation;
  }): void;
  setUnavailable(unavailable: boolean): void;
};

async function openSource(
  open: () => Promise<MembershipSourceContractHarness>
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
    source: membershipSource(
      createMembershipProviders({ all: [billing], checkout: billing.provider })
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

export function describeMembershipSourceContract(
  name: string,
  open: () => Promise<MembershipSourceContractHarness>
): void {
  describe(`${name} is an authoritative membership source`, () =>
    describeAuthoritativeSourceContract(() => openSource(open), {
      discovers: true,
    }));
}
