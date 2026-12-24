import { expect, test } from 'bun:test';
import { registerBillingPrivacyConsumers } from '@product/billing-server/account-privacy-consumers';
import {
  CHECKOUT_SETTLEMENT_CONSUMER,
  registerCheckoutSettlement,
} from '@product/billing-server/checkout-settlement-consumer';
import {
  MEMBERSHIP_RECHECK_CONSUMER,
  registerMembershipRecheck,
} from '@product/billing-server/membership-recheck-consumer';
import { registerPaymentAccessCheck } from '@product/billing-server/payment-access-consumer';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';

function deliveryOf(registry: OutboxConsumerRegistry, id: string) {
  return registry.get(id)?.delivery;
}

test('scheduled billing work is not a change passed on to other people', () => {
  const registry = new OutboxConsumerRegistry();
  registerMembershipRecheck(registry, null);
  registerPaymentAccessCheck(registry);
  registerCheckoutSettlement(registry, null);
  registerBillingPrivacyConsumers(registry, null);

  expect(deliveryOf(registry, MEMBERSHIP_RECHECK_CONSUMER)).toBe('background');
  expect(deliveryOf(registry, 'billing-payment-access')).toBe('background');
  expect(deliveryOf(registry, CHECKOUT_SETTLEMENT_CONSUMER)).toBe('background');
  expect(deliveryOf(registry, 'billing-erase-expired-payment')).toBe(
    'background'
  );
  expect(
    deliveryOf(registry, 'billing-close-deleted-membership')
  ).toBeUndefined();
});
