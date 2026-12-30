import { expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { registerBillingPrivacyConsumers } from '@product/billing-server/account-privacy-consumers';
import {
  CHECKOUT_SETTLEMENT_CONSUMER,
  registerCheckoutSettlement,
} from '@product/billing-server/checkout-settlement-consumer';
import { registerPaymentAccessCheck } from '@product/billing-server/payment-access-consumer';
import {
  registerSubscriptionRecheck,
  SUBSCRIPTION_RECHECK_CONSUMER,
} from '@product/billing-server/subscription-recheck-consumer';
import { SUBSCRIPTION_DELIVERY } from '@product/billing-shared/durable-billing-ids';

function deliveryOf(registry: OutboxConsumerRegistry, id: string) {
  return registry.get(id)?.delivery;
}

test('scheduled billing work is not a change passed on to other people', () => {
  const registry = new OutboxConsumerRegistry();
  registerSubscriptionRecheck(registry, null);
  registerPaymentAccessCheck(registry);
  registerCheckoutSettlement(registry, null);
  registerBillingPrivacyConsumers(registry, null);

  expect(deliveryOf(registry, SUBSCRIPTION_RECHECK_CONSUMER)).toBe(
    'background'
  );
  expect(deliveryOf(registry, 'billing-payment-access')).toBe('background');
  expect(deliveryOf(registry, CHECKOUT_SETTLEMENT_CONSUMER)).toBe('background');
  expect(deliveryOf(registry, 'billing-erase-expired-payment')).toBe(
    'background'
  );
  expect(deliveryOf(registry, SUBSCRIPTION_DELIVERY.close)).toBeUndefined();
});
