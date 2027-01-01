import { describe, expect, test } from 'bun:test';
import type {
  StoreBillingPort,
  StoreBillingProvider,
  StorePurchaseProof,
} from '@platform/payments-shared/offer';
import {
  billingReturnOrigin,
  buyInStore,
  manageSubscription,
  restoreFromStore,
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

const PROOF: StorePurchaseProof = {
  provider: 'apple',
  token: 'receipt-1',
  productId: 'monthly',
};

function visitStore(proof: StorePurchaseProof | null) {
  const steps: string[] = [];
  const note = (step: string) => {
    steps.push(step);
    return Promise.resolve();
  };
  const visit = {
    storeBilling: {
      provider: 'apple',
      purchase: () => note('the store asks').then(() => proof),
      restore: () =>
        note('the store asks').then(() => (proof === null ? [] : [proof])),
      finishTransaction: () => note('the store is told'),
    },
    confirm: (token: string) =>
      note(`the server checks ${token}`).then(() => true),
    refresh: () => void steps.push('asks again'),
    whilePersonDecides: async <T>(decision: Promise<T>) => {
      const answer = await decision;
      steps.push('the person has decided');
      return answer;
    },
  } as const;
  return { steps, visit };
}

const PURCHASE = { accountId: 'ada', priceKey: 'subscription_monthly' };

describe('a visit to the store', () => {
  test('a purchase waits for the person as long as they take, and only for them', async () => {
    const { steps, visit } = visitStore(PROOF);
    await buyInStore({ ...visit, ...PURCHASE });
    expect(steps).toEqual([
      'the store asks',
      'the person has decided',
      'the server checks receipt-1',
      'the store is told',
      'asks again',
    ]);
  });

  test('somebody who closes the store has bought nothing', async () => {
    const { steps, visit } = visitStore(null);
    await buyInStore({ ...visit, ...PURCHASE });
    expect(steps).toEqual(['the store asks', 'the person has decided']);
  });

  test('restoring waits for the person who may have to sign in to the store', async () => {
    const { steps, visit } = visitStore(PROOF);
    expect(await restoreFromStore(visit)).toBe('restored');
    expect(steps).toEqual([
      'the store asks',
      'the person has decided',
      'the server checks receipt-1',
      'the store is told',
      'asks again',
    ]);
  });

  test('an empty store has no purchases to restore', async () => {
    const { steps, visit } = visitStore(null);
    expect(await restoreFromStore(visit)).toBe('empty');
    expect(steps).toEqual([
      'the store asks',
      'the person has decided',
      'asks again',
    ]);
  });

  test('a refused receipt stays unfinished and the restore fails', async () => {
    const { steps, visit } = visitStore(PROOF);
    await expect(
      restoreFromStore({ ...visit, confirm: async () => false })
    ).rejects.toMatchObject({ partial: false });
    expect(steps).not.toContain('the store is told');
  });
});

test('a store that cannot list purchases has not reported an empty account', async () => {
  const { steps, visit } = visitStore(null);
  await expect(
    restoreFromStore({
      ...visit,
      storeBilling: {
        ...visit.storeBilling,
        restore: async () => {
          throw new Error('Store unavailable');
        },
      },
    })
  ).rejects.toThrow('Store unavailable');
  expect(steps).toEqual([]);
});

test('a receipt from another store is neither submitted nor finished', async () => {
  const { steps, visit } = visitStore({ ...PROOF, provider: 'google' });
  await expect(restoreFromStore(visit)).rejects.toMatchObject({
    partial: false,
  });
  expect(steps).not.toContain('the server checks receipt-1');
  expect(steps).not.toContain('the store is told');
});

test.each(['refusal', 'confirmation error', 'finish error'])(
  'a first receipt with a %s does not prevent restoring the next receipt',
  async (failure) => {
    const { steps, visit } = visitStore(PROOF);
    const next = { ...PROOF, token: 'receipt-2', transactionId: 'second' };
    const finished: StorePurchaseProof[] = [];
    const result = restoreFromStore({
      ...visit,
      confirm: async (token, provider) => {
        steps.push(`check ${provider} ${token}`);
        if (token === next.token) return true;
        if (failure === 'confirmation error') throw new Error('Offline');
        return failure !== 'refusal';
      },
      storeBilling: {
        ...visit.storeBilling,
        restore: async () => [PROOF, next],
        finishTransaction: async (proof) => {
          if (proof === PROOF && failure === 'finish error')
            throw new Error('Store unavailable');
          finished.push(proof);
        },
      },
    });
    await expect(result).rejects.toMatchObject({ partial: true });
    expect(finished).toEqual([next]);
    expect(steps).toEqual([
      'the person has decided',
      'check apple receipt-1',
      'check apple receipt-2',
      'asks again',
    ]);
  }
);
