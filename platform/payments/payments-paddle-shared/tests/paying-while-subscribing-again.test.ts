import { expect, test } from 'bun:test';
import { PaddleSubscriptionBilling } from '@platform/payments-paddle-shared/paddle-subscription';
import {
  CONTRACT_NOW_MS,
  CONTRACT_OFFER,
} from '@platform/payments-shared/contract-fixtures';

const CUSTOMER = 'ctm_1';
const SUBSCRIPTION = {
  id: 'sub_paid',
  customer_id: CUSTOMER,
  status: 'active',
  items: [
    { price: { custom_data: { catalog_price_id: 'subscription_monthly' } } },
  ],
};
const PRICE = {
  id: 'pri_monthly',
  status: 'active',
  product_id: 'pro_1',
  description: 'Monthly',
  name: null,
  unit_price: { currency_code: 'USD', amount: '700' },
  unit_price_overrides: [],
  billing_cycle: { interval: 'month', frequency: 1 },
  trial_period: null,
  custom_data: { catalog_price_id: 'subscription_monthly' },
};

const OPEN_CHECKOUT = {
  id: 'txn_open',
  status: 'ready',
  items: [{ quantity: 1, price: PRICE }],
  customer_id: CUSTOMER,
  checkout: { url: 'https://pay.test/txn_open' },
};

function paddleSays(path: string, paid: boolean): readonly unknown[] {
  switch (path) {
    case '/subscriptions':
      return paid ? [SUBSCRIPTION] : [];
    case '/transactions':
      return paid ? [] : [OPEN_CHECKOUT];
    case '/prices':
      return [PRICE];
    default:
      throw new Error(`Unexpected Paddle request: ${path}`);
  }
}

async function subscribesAgain(paysBeforeRequest: number) {
  const requests: string[] = [];
  const written: string[] = [];
  const billing = new PaddleSubscriptionBilling({
    origin: 'https://paddle.test',
    apiKey: 'fixture',
    webhookSecret: null,
    offer: CONTRACT_OFFER,
    now: () => CONTRACT_NOW_MS,
    fetch: async (url, init) => {
      const { pathname } = new URL(String(url));
      const paid = requests.length >= paysBeforeRequest;
      requests.push(pathname);
      if (init?.method === 'GET')
        return Response.json({ data: paddleSays(pathname, paid) });
      written.push(pathname);
      return Response.json({ data: { ...OPEN_CHECKOUT, id: 'txn_second' } });
    },
  });
  const answer = await billing.startCheckout({
    accountId: 'acc_1',
    customerId: CUSTOMER,
    email: 'alice@example.test',
    returnUrl: 'https://app.test/billing',
  });
  return { answer, requests, written };
}

test.each([
  ['before anything was asked', 0],
  ['after the subscriptions were read', 1],
])(
  'subscribing again shows the subscription that was paid %s',
  async (_when, at) => {
    const { answer, written } = await subscribesAgain(at);
    expect(answer).toMatchObject({
      kind: 'live_subscription',
      customerId: CUSTOMER,
      change: { subscriptionId: 'sub_paid' },
    });
    expect(written).toEqual([]);
  }
);

test('subscribing again returns to the open checkout and never opens a second one', async () => {
  const { answer, requests, written } = await subscribesAgain(2);
  expect(answer).toEqual({
    kind: 'checkout',
    customerId: CUSTOMER,
    url: OPEN_CHECKOUT.checkout.url,
  });
  expect(requests).toEqual(['/subscriptions', '/transactions']);
  expect(written).toEqual([]);
});
