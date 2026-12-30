import { describe, expect, test } from 'bun:test';
import type {
  StoreBillingPort,
  StoreBillingProvider,
} from '@platform/payments-shared/store-billing-port';
import {
  billingReturnOrigin,
  manageSubscription,
} from '@product/billing-client/manage-subscription';
import { openBillingPortal } from '@product/billing-shared/billing-operations';

async function opened(args: {
  readonly store: StoreBillingProvider | null;
  readonly subscriptionProvider: string | null;
}): Promise<readonly string[]> {
  const pages: string[] = [];
  const storeBilling: StoreBillingPort | undefined =
    args.store === null
      ? undefined
      : {
          provider: args.store,
          loadProducts: () => Promise.resolve([]),
          purchase: () => Promise.resolve(null),
          restore: () => Promise.resolve([]),
          finishTransaction: () => Promise.resolve(),
          openManagement: () => {
            pages.push('store');
            return Promise.resolve();
          },
        };
  await manageSubscription({
    storeBilling,
    hostedBillingAvailable: args.store === null,
    subscriptionProvider: args.subscriptionProvider,
    openPortal: () => {
      pages.push('portal');
      return Promise.resolve();
    },
  });
  return pages;
}

describe('managing a subscription', () => {
  // regression: billing-native-app-cannot-manage-web-subscription
  test('a subscription bought on the web opens its portal from the iOS and Android apps', async () => {
    for (const store of ['apple', 'google'] as const) {
      expect(
        await opened({ store, subscriptionProvider: 'stripe' })
      ).toStrictEqual(['portal']);
    }
  });

  test('a subscription bought in this store opens the store', async () => {
    expect(
      await opened({ store: 'apple', subscriptionProvider: 'apple' })
    ).toStrictEqual(['store']);
    expect(
      await opened({ store: 'google', subscriptionProvider: 'google' })
    ).toStrictEqual(['store']);
  });

  test('a subscription bought in the other store opens the portal', async () => {
    expect(
      await opened({ store: 'apple', subscriptionProvider: 'google' })
    ).toStrictEqual(['portal']);
  });

  test('with no known provider a native app opens its store', async () => {
    expect(
      await opened({ store: 'apple', subscriptionProvider: null })
    ).toStrictEqual(['store']);
  });

  test('the web always opens the portal', async () => {
    expect(
      await opened({ store: null, subscriptionProvider: 'apple' })
    ).toStrictEqual(['portal']);
  });

  test('the portal opened from a native app has a return page it accepts', async () => {
    const origin = billingReturnOrigin({
      appOrigin: 'capacitor://localhost',
      hostedBillingAvailable: false,
      webOrigin: 'https://www.product.test',
    });
    const checked = await openBillingPortal.args['~standard'].validate({
      returnUrl: `${origin}/more/billing`,
    });
    expect(checked.issues).toBeUndefined();
  });
});
