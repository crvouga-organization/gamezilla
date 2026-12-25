import { expect, test } from 'bun:test';
import type { PaddleFetch } from '@platform/payments-paddle-shared/paddle-api';
import { PaddleSubscriptionBilling } from '@platform/payments-paddle-shared/paddle-subscription';
import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import { customer, fixture, now, subscription } from './settlement-fixture';

function billingWith(fetch: PaddleFetch) {
  return new PaddleSubscriptionBilling({
    apiKey: 'fixture',
    webhookSecret: null,
    offer: CONTRACT_OFFER,
    now: () => now,
    origin: 'https://paddle.test',
    fetch,
  });
}

const account = { accountId: 'alice', returnUrl: 'https://app.test/billing' };

test('cancellation is immediate and skips missing or already canceled subscriptions', async () => {
  const active = fixture();
  await active.billing.cancelSubscription(subscription.id);
  expect(active.writes).toEqual([
    {
      path: '/subscriptions/sub_1/cancel',
      body: { effective_from: 'immediately' },
    },
  ]);
  for (const row of [null, { ...subscription, status: 'canceled' }]) {
    const ended = fixture({ subscription: row });
    await ended.billing.cancelSubscription(subscription.id);
    expect(ended.writes).toEqual([]);
  }
});

test('new customer checkout needs an email and propagates provider outages', async () => {
  const requests: string[] = [];
  const billing = billingWith(async (url, init) => {
    requests.push(init?.method + ' ' + new URL(String(url)).pathname);
    return Response.json({ error: {} }, { status: 503 });
  });
  const input = { ...account, customerId: null };
  await expect(
    billing.startCheckout({ ...input, email: null })
  ).rejects.toThrow('needs an email');
  expect(requests).toEqual([]);
  await expect(
    billing.startCheckout({ ...input, email: 'alice@example.test' })
  ).rejects.toThrow('HTTP 503');
  expect(requests).toEqual(['POST /customers']);
});

test('opening the customer portal returns the overview link for that customer', async () => {
  const overview = 'https://portal.test/alice';
  const billing = billingWith(async (url, init) => {
    expect(init?.method).toBe('POST');
    expect(new URL(String(url)).pathname).toBe(
      '/customers/ctm_alice/portal-sessions'
    );
    return Response.json({ data: { urls: { general: { overview } } } });
  });
  expect(
    await billing.openPortal({ ...account, customerId: customer })
  ).toEqual({ url: overview });
});

function closingCheckout(status: number) {
  return billingWith(async (url, init) => {
    const path = new URL(String(url)).pathname;
    switch (init?.method + ' ' + path) {
      case 'GET /transactions':
        return Response.json({
          data: [{ id: 'txn_1', status: 'ready', customer_id: customer }],
        });
      case 'PATCH /transactions/txn_1':
        return Response.json({ error: {} }, { status });
      case 'GET /subscriptions':
        return Response.json({ data: [subscription] });
      default:
        throw new Error('Unexpected Paddle request ' + path);
    }
  }).closeCheckouts(customer);
}

test('a checkout cancellation conflict rechecks for payment but an outage propagates', async () => {
  expect(await closingCheckout(409)).toMatchObject({
    subscriptionId: subscription.id,
  });
  await expect(closingCheckout(503)).rejects.toThrow('HTTP 503');
});
