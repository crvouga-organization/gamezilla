import { expect, test } from 'bun:test';
import { stripePaidCheckoutReturnUrl } from '@platform/payments-shared/checkout-return';
import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import { STRIPE_CHECKOUT_SELECTION_KEY } from '@platform/payments-stripe-server/stripe-checkout-reuse';
import { createStripeSubscriptionBilling } from '@platform/payments-stripe-server/stripe-subscription';

const NOW_MS = 1_800_000_000_000;
const NOW_S = NOW_MS / 1000;
const RETURN_URL = 'https://app.test/billing';
const OPEN_CHECKOUT = 'https://checkout.stripe.test/c/pay/cs_open';

const SUBSCRIPTION = {
  id: 'sub_paid',
  object: 'subscription',
  customer: 'cus_1',
  status: 'active',
  current_period_end: NOW_S + 86_400,
  items: {
    object: 'list',
    data: [
      {
        id: 'si_paid',
        price: {
          id: 'price_monthly',
          lookup_key: 'subscription_monthly',
          currency: 'usd',
          unit_amount: 700,
        },
      },
    ],
  },
};

function listOf(data: readonly unknown[]): object {
  return { object: 'list', data, has_more: false };
}

function stripeSays(
  path: string,
  paid: boolean,
  selection: string | null
): object {
  switch (path) {
    case '/v1/subscriptions':
      return listOf(paid ? [SUBSCRIPTION] : []);
    case '/v1/checkout/sessions':
      if (selection === null) return listOf([]);
      return listOf([
        {
          id: 'cs_open',
          object: 'checkout.session',
          mode: 'subscription',
          status: paid ? 'complete' : 'open',
          url: paid ? null : OPEN_CHECKOUT,
          success_url: stripePaidCheckoutReturnUrl(RETURN_URL),
          metadata: { [STRIPE_CHECKOUT_SELECTION_KEY]: selection },
          created: NOW_S - 60,
          expires_at: NOW_S + 86_340,
        },
      ]);
    case '/v1/prices':
      return listOf([{ id: 'price_monthly' }]);
    case '/v1/customers/cus_1':
      return { id: 'cus_1', object: 'customer', balance: 0 };
    default:
      throw new Error(`Unexpected Stripe request: ${path}`);
  }
}

function selectionIn(body: unknown): string | null {
  return new URLSearchParams(String(body)).get(
    `metadata[${STRIPE_CHECKOUT_SELECTION_KEY}]`
  );
}

async function subscribesAgain(paysBeforeRequest: number) {
  const requests: string[] = [];
  const written: string[] = [];
  const opened: { selection: string | null } = { selection: null };
  const billing = createStripeSubscriptionBilling({
    secretKey: 'sk_test_again',
    webhookSecret: null,
    offer: CONTRACT_OFFER,
    now: () => NOW_MS,
    transport: {
      origin: 'http://stripe.again:12111',
      fetch: async (input, init) => {
        const { pathname } = new URL(String(input));
        const paid =
          opened.selection !== null && requests.length >= paysBeforeRequest;
        requests.push(pathname);
        if ((init?.method ?? 'GET') === 'GET')
          return Response.json(stripeSays(pathname, paid, opened.selection));
        written.push(pathname);
        opened.selection = selectionIn(init?.body);
        return Response.json({ id: 'cs_open', url: OPEN_CHECKOUT });
      },
    },
  });
  const subscribe = () =>
    billing.startCheckout({
      accountId: 'acc_1',
      customerId: 'cus_1',
      email: 'alice@example.test',
      returnUrl: RETURN_URL,
    });
  const first = await subscribe();
  expect(written).toEqual(['/v1/checkout/sessions']);
  requests.length = 0;
  written.length = 0;
  return { first, answer: await subscribe(), requests, written };
}

const LIVE_SUBSCRIPTION = {
  kind: 'live_subscription',
  customerId: 'cus_1',
  change: { subscriptionId: 'sub_paid' },
};

test.each([
  ['before anything was asked', 0],
  ['after the subscriptions were read', 1],
])(
  'subscribing again shows the subscription that was paid %s',
  async (_when, at) => {
    const { answer, written } = await subscribesAgain(at);
    expect(answer).toMatchObject(LIVE_SUBSCRIPTION);
    expect(written).toEqual([]);
  }
);

test('subscribing again returns to the open checkout and never opens a second one', async () => {
  const { first, answer, requests, written } = await subscribesAgain(2);
  expect(first).toEqual({
    kind: 'checkout',
    customerId: 'cus_1',
    url: OPEN_CHECKOUT,
  });
  expect(answer).toEqual(first);
  expect(requests).toEqual(['/v1/subscriptions', '/v1/checkout/sessions']);
  expect(written).toEqual([]);
});
