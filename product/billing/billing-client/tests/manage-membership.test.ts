import { describe, expect, test } from 'bun:test';
import {
  billingReturnOrigin,
  manageMembership,
} from '@libs/billing-client-ts/manage-membership';
import { openBillingPortal } from '@libs/billing-shared-ts/billing-operations';
import type {
  StoreBillingPort,
  StoreBillingProvider,
} from '@pkgs/billing-root-shared-ts/store-billing-port';

async function opened(args: {
  readonly store: StoreBillingProvider | null;
  readonly membershipProvider: string | null;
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
  await manageMembership({
    storeBilling,
    hostedBillingAvailable: args.store === null,
    membershipProvider: args.membershipProvider,
    openPortal: () => {
      pages.push('portal');
      return Promise.resolve();
    },
  });
  return pages;
}

describe('managing a membership', () => {
  // regression: billing-native-app-cannot-manage-web-membership
  test('a membership bought on the web opens its portal from the iOS and Android apps', async () => {
    for (const store of ['apple', 'google'] as const) {
      expect(
        await opened({ store, membershipProvider: 'stripe' })
      ).toStrictEqual(['portal']);
    }
  });

  test('a membership bought in this store opens the store', async () => {
    expect(
      await opened({ store: 'apple', membershipProvider: 'apple' })
    ).toStrictEqual(['store']);
    expect(
      await opened({ store: 'google', membershipProvider: 'google' })
    ).toStrictEqual(['store']);
  });

  test('a membership bought in the other store opens the portal', async () => {
    expect(
      await opened({ store: 'apple', membershipProvider: 'google' })
    ).toStrictEqual(['portal']);
  });

  test('with no known provider a native app opens its store', async () => {
    expect(
      await opened({ store: 'apple', membershipProvider: null })
    ).toStrictEqual(['store']);
  });

  test('the web always opens the portal', async () => {
    expect(
      await opened({ store: null, membershipProvider: 'apple' })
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
