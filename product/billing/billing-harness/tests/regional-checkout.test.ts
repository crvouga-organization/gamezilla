import '@product/test-world-harness/preload';

import { afterEach, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import type { StoreBillingPort } from '@platform/payments-shared/offer';
import type {
  StartCheckoutInput,
  StartCheckoutResult,
} from '@platform/payments-shared/subscription';
import { openBilling } from '@product/billing-harness/billing-actions';
import { pressBillingButton } from '@product/billing-harness/billing-gestures';
import {
  offerPriceShown,
  subscribePriceShown,
} from '@product/billing-harness/offer-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { openHarness } from './open-billing-harness';

const MONTHLY = 'subscription_monthly';
const YEARLY = 'subscription_yearly';

const originalLocales = ['languages', 'language'].map(
  (key) => [key, Object.getOwnPropertyDescriptor(navigator, key)] as const
);

afterEach(() => {
  for (const [key, descriptor] of originalLocales) {
    if (descriptor) Object.defineProperty(navigator, key, descriptor);
    else Reflect.deleteProperty(navigator, key);
  }
});

function setDeviceLocale(locale: string, languages = [locale, 'en-CA']) {
  Object.defineProperties(navigator, {
    language: { configurable: true, value: locale },
    languages: { configurable: true, value: languages },
  });
}

const chooseYearly = scenarioAction({
  name: 'chooseYearly',
  act: async (s) =>
    (await actorUi(s, 'alice')).get(Handles.billingPrice(YEARLY)).tap(),
});

function simulatedCheckout() {
  const start = mock(
    async (input: StartCheckoutInput): Promise<StartCheckoutResult> => ({
      kind: 'checkout',
      customerId: 'customer-test',
      url: input.returnUrl,
    })
  );
  const subscribe = scenarioAction({
    name: 'subscribe',
    act: async (s) => {
      for (const id of s.harness.serverIds()) {
        const provider = present(
          s.harness.serverEnv(id)?.billing?.checkout,
          'the simulated provider'
        );
        provider.startCheckout = start;
      }
      await pressBillingButton(s, 'alice', 'subscribe');
    },
  });
  return { subscribe, start };
}

test.each([
  ['en-GB', 'gbp', ['£5.70', '£48.90'], YEARLY],
  ['ja-JP', 'jpy', ['¥1,050', '¥8,990'], MONTHLY],
  ['hi-IN', 'inr', ['₹499.00', '₹4,299.00'], YEARLY],
  ['en-NZ', 'usd', ['$7.00', '$60.00'], MONTHLY],
  ['ja', 'usd', ['$7.00', '$60.00'], YEARLY],
] as const)(
  'device locale %s shows and requests the selected plan in %s',
  async (locale, currency, [monthly, yearly], priceKey) => {
    setDeviceLocale(locale);
    await using s = await openHarness({ mode: 'fast' });
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(openBilling, 'alice');
    expect(await s.read(offerPriceShown, 'alice', MONTHLY)).toMatchObject({
      amount: monthly,
    });
    expect(await s.read(offerPriceShown, 'alice', YEARLY)).toMatchObject({
      amount: yearly,
    });
    if (priceKey === YEARLY) await s.apply(chooseYearly);
    expect(await s.read(subscribePriceShown, 'alice')).toMatchObject({
      amount: priceKey === YEARLY ? yearly : monthly,
      per: priceKey === YEARLY ? 'year' : 'month',
    });
    const checkout = simulatedCheckout();
    await s.apply(checkout.subscribe);
    expect(checkout.start).toHaveBeenCalledTimes(1);
    expect(checkout.start.mock.calls[0]?.[0]).toMatchObject({
      priceKey,
      currency,
    });
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'a change of region keeps the selected interval and updates its checkout currency',
  async () => {
    setDeviceLocale('en-GB');
    await using s = await openHarness({ mode: 'fast' });
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(openBilling, 'alice');
    await s.apply(chooseYearly);
    expect(await s.read(subscribePriceShown, 'alice')).toMatchObject({
      amount: '£48.90',
      per: 'year',
    });
    setDeviceLocale('en-IN', []);
    const WindowEvent = eventConstructor(window);
    window.dispatchEvent(new WindowEvent('languagechange'));
    expect(await s.read(subscribePriceShown, 'alice')).toMatchObject({
      amount: '₹4,299.00',
      per: 'year',
    });
    const checkout = simulatedCheckout();
    await s.apply(checkout.subscribe);
    expect(checkout.start.mock.calls[0]?.[0]).toMatchObject({
      priceKey: YEARLY,
      currency: 'inr',
    });
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);

test(
  'a native store quote and purchase take precedence over the device region',
  async () => {
    setDeviceLocale('ja-JP');
    const purchase = mock<StoreBillingPort['purchase']>(async () => null);
    const storeBilling: StoreBillingPort = {
      provider: 'apple',
      loadProducts: async () => [
        {
          priceKey: MONTHLY,
          productId: 'monthly',
          displayPrice: '€6.99',
          currencyCode: 'EUR',
        },
      ],
      purchase,
      restore: async () => [],
      finishTransaction: async () => {},
      openManagement: async () => {},
    };
    await using s = await openHarness({ mode: 'fast' });
    await s.apply(
      scenarioAction({
        name: 'openStoreApp',
        act: async ({ harness }) => {
          const env = await harness.client('alice');
          await harness.spawnClient('alice', {
            ...env,
            storeBilling,
            hostedBillingAvailable: false,
          });
        },
      })
    );
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(openBilling, 'alice');
    expect(await s.read(offerPriceShown, 'alice', MONTHLY)).toMatchObject({
      amount: '€6.99',
    });
    expect(await s.read(offerPriceShown, 'alice', YEARLY)).toBeNull();
    expect(await s.read(subscribePriceShown, 'alice')).toMatchObject({
      amount: '€6.99',
      per: 'month',
    });
    const checkout = simulatedCheckout();
    await s.apply(checkout.subscribe);
    expect(purchase).toHaveBeenCalledWith({
      priceKey: MONTHLY,
      accountId: expect.any(String),
    });
    expect(checkout.start).not.toHaveBeenCalled();
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
