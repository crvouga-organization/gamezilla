import { expect, test } from 'bun:test';
import { PaddleApi } from '@platform/payments-paddle-shared/paddle-api';
import { isPaddleCustomer } from '@platform/payments-paddle-shared/paddle-guards';
import { signPaddlePayload } from '@platform/payments-paddle-shared/signature';
import {
  customer,
  fixture,
  lines,
  now,
  paid,
  refund,
  subscription,
  transaction,
  when,
} from './settlement-fixture';

function delivery(
  eventType: string,
  data: unknown,
  occurredAt = when,
  age = 0
) {
  const rawBody = JSON.stringify({
    event_type: eventType,
    event_id: 'evt_1',
    occurred_at: occurredAt,
    data,
  });
  const header = signPaddlePayload({
    secret: 'fixture',
    payload: rawBody,
    timestampS: now / 1000 - age,
  });
  return { rawBody, headers: new Headers({ 'paddle-signature': header }) };
}

test('Paddle aggregates approved refunds only and uses the latest capture on the requested completed transaction', async () => {
  const { billing, reads } = fixture({
    adjustments: [
      refund,
      { ...refund, id: 'adj_2', status: 'pending_approval' },
      { ...refund, id: 'adj_3', action: 'credit' },
      { ...refund, id: 'adj_4', totals: { total: '50' } },
    ],
  });
  expect(await billing.readPayments(customer)).toEqual([
    {
      id: transaction,
      currency: 'USD',
      paidAtMs: Date.parse(when),
      amountMinor: 700,
      refundedMinor: 250,
    },
  ]);
  expect(reads.map((url) => url.pathname)).toEqual([
    '/transactions',
    '/adjustments',
  ]);
  expect(reads[0]?.searchParams.get('customer_id')).toBe(customer);
  expect(reads[1]?.searchParams.get('transaction_id')).toBe(transaction);
});

test('zero-value trials are not payment evidence', async () => {
  const free = {
    ...paid,
    details: { totals: { grand_total: '0' } },
    payments: [],
  };
  const { billing, reads } = fixture({ payments: [free] });
  expect(await billing.readPayments(customer)).toEqual([]);
  expect(reads).toHaveLength(1);
});

test('incomplete or mismatched transaction histories must not look settled', async () => {
  for (const input of [
    { payments: [{ ...paid, customer_id: 'ctm_other' }] },
    { payments: [{ ...paid, status: 'ready' }] },
    { payments: [paid, paid] },
    { payments: [{ ...paid, currency_code: '' }] },
    { payments: [{ ...paid, payments: [] }] },
    {
      payments: [
        { ...paid, payments: [{ status: 'captured', captured_at: 'invalid' }] },
      ],
    },
    ...['1.25', '1e4', '-1', '9007199254740992', '', null].map(
      (grand_total) => ({
        payments: [{ ...paid, details: { totals: { grand_total } } }],
      })
    ),
    { incomplete: true },
    { adjustments: [{ ...refund, transaction_id: 'txn_other' }] },
    { adjustments: [{ ...refund, currency_code: 'EUR' }] },
    { adjustments: [{ ...refund, totals: { total: '701' } }] },
    { adjustments: [{ ...refund, totals: { total: '-5' } }] },
    { adjustments: [refund, refund] },
  ]) {
    const { billing, writes } = fixture(input);
    await expect(billing.readPayments(customer)).rejects.toThrow('paddle:');
    expect(writes).toEqual([]);
  }
});

test('Paddle only requests an outstanding refund once and holds while approval is pending', async () => {
  const { billing, writes } = fixture();
  await billing.refundPayment(transaction);
  expect(writes).toEqual([
    {
      path: '/adjustments',
      body: {
        action: 'refund',
        transaction_id: transaction,
        type: 'partial',
        tax_mode: 'internal',
        items: [{ item_id: 'item_1', type: 'partial', amount: '500' }],
        reason: 'Subscription payment after confirmed account deletion',
      },
    },
  ]);
  for (const adjustments of [
    [{ ...refund, status: 'pending_approval' }],
    [
      {
        ...refund,
        totals: { total: '700' },
        items: [{ item_id: 'item_1', totals: { total: '700' } }],
      },
    ],
  ]) {
    const retry = fixture({ adjustments });
    await retry.billing.refundPayment(transaction);
    expect(retry.writes).toEqual([]);
  }
});

test('a refund cannot use another transaction or an unknown line item', async () => {
  for (const input of [
    { lines: { details: lines.details } },
    { lines: { ...lines, id: 'txn_other' } },
    { adjustments: [{ ...refund, transaction_id: 'txn_other' }] },
    { adjustments: [{ ...refund, currency_code: 'EUR' }] },
    { adjustments: [{ ...refund, totals: { total: '250' } }] },
    {
      adjustments: [
        { ...refund, items: [{ item_id: 'other', totals: { total: '200' } }] },
      ],
    },
    {
      lines: {
        ...lines,
        details: {
          totals: { grand_total: '1400' },
          line_items: [
            ...lines.details.line_items,
            ...lines.details.line_items,
          ],
        },
      },
    },
  ]) {
    const { billing, writes } = fixture(input);
    await expect(billing.refundPayment(transaction)).rejects.toThrow('paddle:');
    expect(writes).toEqual([]);
  }
});

test('duplicate Paddle deliveries re-read current subscription and preserve cancellation boundaries', async () => {
  const { billing } = fixture();
  const input = delivery('subscription.updated', subscription);
  const first = await billing.readCallback(input);
  expect(first).toMatchObject({
    kind: 'subscription',
    subscriptionId: 'sub_1',
    customerId: customer,
    changedAtMs: Date.parse(when),
    offerPriceKey: 'subscription_monthly',
    subscription: { status: 'active', endsAtPeriodEnd: false },
  });
  expect(await billing.readCallback(input)).toEqual(first);
  const replay = fixture({
    subscription: { ...subscription, status: 'paused', paused_at: when },
  });
  expect(await replay.billing.readCallback(input)).toMatchObject({
    kind: 'subscription',
    subscription: { status: 'ended', periodEndMs: Date.parse(when) },
  });
  const stale = delivery('subscription.updated', subscription, when, 6);
  expect(await billing.readCallback(stale)).toEqual({ kind: 'unverified' });
  expect(
    await fixture({ subscription: null }).billing.readCallback(input)
  ).toEqual({ kind: 'ignored' });
});

test('a signed payment requires an event timestamp, customer and transaction', async () => {
  for (const input of [
    delivery('transaction.completed', { customer_id: customer }),
    delivery(
      'transaction.completed',
      { id: transaction, customer_id: customer },
      'invalid'
    ),
    delivery('transaction.completed', { id: transaction }),
  ]) {
    const { billing } = fixture();
    expect(await billing.readCallback(input)).toEqual({ kind: 'ignored' });
  }
});

test('subscription reads and callback changes refuse inconsistent customer or subscription identities', async () => {
  const wrongCustomer = { ...subscription, customer_id: 'ctm_bob' };
  const wrongId = fixture({ subscription: { ...subscription, id: 'sub_bob' } });
  await expect(wrongId.billing.cancelSubscription('sub_1')).rejects.toThrow(
    'subscription'
  );
  expect(wrongId.writes).toEqual([]);
  const other = fixture({ subscription: wrongCustomer });
  await expect(other.billing.readLiveSubscription(customer)).rejects.toThrow(
    'customer'
  );
  await expect(
    other.billing.readCallback(delivery('subscription.updated', subscription))
  ).rejects.toThrow('customer');
  await expect(
    other.billing.listSubscriptions({
      customerId: customer,
      cursor: null,
      limit: 10,
      endedSinceMs: null,
    })
  ).rejects.toThrow('customer');
});

test('paging follows a complete customer history, never a truncated result', async () => {
  const calls: URL[] = [];
  const api = new PaddleApi({
    origin: 'https://paddle.test',
    apiKey: 'fixture',
    fetch: async (input) => {
      const url = new URL(String(input));
      const index = calls.length;
      calls.push(url);
      const has_more = index === 0 || url.pathname === '/endless';
      return Response.json({
        data: [
          {
            id: 'ctm_' + String(index),
            email: 'subscriber@test.invalid',
            custom_data: null,
          },
        ],
        meta: {
          pagination: {
            has_more,
            next:
              'https://paddle.test' + url.pathname + '?after=' + String(index),
          },
        },
      });
    },
  });
  const page = await api.list('/customers', isPaddleCustomer);
  expect(page.map((row) => row.id)).toEqual(['ctm_0', 'ctm_1']);
  expect(calls[1]?.search).toBe('?after=0');
  await expect(api.list('/endless', isPaddleCustomer)).rejects.toThrow(
    'pagination limit'
  );
  expect(calls).toHaveLength(102);
});

test('live subscription, scheduled change, failed renewal and terminated subscription retain their distinct meanings', async () => {
  for (const [status, expected] of Object.entries({
    active: 'active',
    trialing: 'trialing',
    past_due: 'delinquent',
    canceled: 'ended',
    unknown: 'ended',
  })) {
    const { billing } = fixture({
      subscription: {
        ...subscription,
        status,
        scheduled_change: { action: 'pause' },
      },
    });
    const change = await billing.readSubscription(subscription.id);
    expect(change?.subscription).toMatchObject({
      status: expected,
      endsAtPeriodEnd: expected !== 'ended',
    });
  }
  const { billing } = fixture();
  expect(await billing.readLiveSubscription(customer)).toEqual(
    await billing.readSubscription(subscription.id)
  );
  expect(
    await billing.listSubscriptions({
      customerId: customer,
      limit: 10,
      cursor: null,
      endedSinceMs: null,
    })
  ).toMatchObject({
    cursor: null,
    subscriptions: [{ customerId: customer, subscriptionId: subscription.id }],
  });
});

test('an unreimbursed payment requests a full refund and a pending approval prevents another write', async () => {
  const { billing, writes } = fixture({ adjustments: [] });
  await billing.refundPayment(transaction);
  expect(writes).toMatchObject([
    {
      path: '/adjustments',
      body: { action: 'refund', transaction_id: transaction, type: 'full' },
    },
  ]);
  const pending = fixture({
    adjustments: [{ ...refund, status: 'pending_approval' }],
  });
  await pending.billing.refundPayment(transaction);
  expect(pending.writes).toEqual([]);
  expect(pending.reads).toHaveLength(1);
});

test('an unrecognized refund state cannot trigger a second full write', async () => {
  const { billing, writes } = fixture({
    adjustments: [{ ...refund, status: 'unrecognized' }],
  });
  await expect(billing.refundPayment(transaction)).rejects.toThrow('paddle:');
  expect(writes).toEqual([]);
});

test('approved adjustments need complete line amounts before the remaining balance is returned', async () => {
  for (const items of [
    [],
    [{ item_id: 'item_1', totals: {} }],
    [{ item_id: 'item_1', totals: { total: '701' } }],
  ]) {
    const { billing, writes } = fixture({
      adjustments: [
        {
          ...refund,
          items,
          totals: { total: items.length === 0 ? '0' : '701' },
        },
      ],
      lines: {
        ...lines,
        details: {
          totals: { grand_total: '1200' },
          line_items: [
            ...lines.details.line_items,
            { id: 'item_2', totals: { total: '500' } },
          ],
        },
      },
    });
    await expect(billing.refundPayment(transaction)).rejects.toThrow('paddle:');
    expect(writes).toEqual([]);
  }
});

test('refund retries preserve the sum across prior adjustments without subtracting rejected entries', async () => {
  const { billing, writes } = fixture({
    adjustments: [
      refund,
      { ...refund, id: 'adj_2' },
      { ...refund, id: 'adj_3', status: 'rejected' },
      { ...refund, id: 'adj_4', action: 'credit' },
    ],
  });
  await billing.refundPayment(transaction);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    body: { type: 'partial', items: [{ item_id: 'item_1', amount: '300' }] },
  });
});

test('an unknown adjustment action cannot hide a previous refund or trigger a full refund', async () => {
  for (const action of ['', '  ', 'refund ', 'unknown']) {
    const { billing, writes } = fixture({
      adjustments: [{ ...refund, action }],
    });
    await expect(billing.refundPayment(transaction)).rejects.toThrow('paddle:');
    await expect(billing.readPayments(customer)).rejects.toThrow('paddle:');
    expect(writes).toEqual([]);
  }
});

test('partial refunds require the payment total to agree with the entire set of line amounts', async () => {
  const adjustments = [
    {
      ...refund,
      totals: { total: '500' },
      items: [{ item_id: 'item_1', totals: { total: '500' } }],
    },
  ];
  for (const [grand_total, total] of [
    ['700', '2000'],
    ['700', '600'],
    ['-1', '700'],
    ['1e3', '700'],
    [undefined, '700'],
    ['9007199254740992', '700'],
  ]) {
    const { billing, writes } = fixture({
      adjustments,
      lines: {
        ...lines,
        details: {
          totals: { grand_total },
          line_items: [{ id: 'item_1', totals: { total } }],
        },
      },
    });
    await expect(billing.refundPayment(transaction)).rejects.toThrow('paddle:');
    expect(writes).toEqual([]);
  }
});

test('an approved refund covering one item leaves exactly the unpaid items within the payment total', async () => {
  const { billing, writes } = fixture({
    lines: {
      ...lines,
      details: {
        ...lines.details,
        line_items: [
          { id: 'item_1', totals: { total: '200' } },
          { id: 'item_2', totals: { total: '300' } },
          { id: 'item_3', totals: { total: '200' } },
        ],
      },
    },
  });
  await billing.refundPayment(transaction);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    body: {
      type: 'partial',
      items: [
        { item_id: 'item_2', type: 'partial', amount: '300' },
        { item_id: 'item_3', type: 'partial', amount: '200' },
      ],
    },
  });
});

test('unsigned or malformed callbacks cannot trigger a subscription read', async () => {
  const { billing, reads } = fixture();
  const valid = delivery('subscription.updated', subscription);
  const rawBody = '{';
  const header = signPaddlePayload({
    secret: 'fixture',
    payload: rawBody,
    timestampS: now / 1000,
  });
  for (const input of [
    { rawBody: valid.rawBody, headers: new Headers() },
    { rawBody, headers: new Headers({ 'paddle-signature': header }) },
  ]) {
    expect(await billing.readCallback(input)).toEqual({ kind: 'unverified' });
  }
  expect(reads).toEqual([]);
});

test('unrelated events and subscriptions without an ID are ignored before lookup', async () => {
  const { billing, reads } = fixture();
  for (const input of [
    delivery('customer.updated', { id: customer }),
    delivery('subscription.updated', { customer_id: customer }),
  ]) {
    expect(await billing.readCallback(input)).toEqual({ kind: 'ignored' });
  }
  expect(reads).toEqual([]);
});

test('a subscription without a customer cannot change subscription', async () => {
  const { billing } = fixture({
    subscription: { ...subscription, customer_id: '' },
  });
  expect(await billing.readSubscription(subscription.id)).toBeNull();
});
