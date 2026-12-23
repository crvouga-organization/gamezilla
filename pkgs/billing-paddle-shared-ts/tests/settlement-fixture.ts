import { PaddleMembershipBilling } from '@pkgs/billing-paddle-shared-ts/paddle-membership';
import {
  CONTRACT_NOW_MS,
  CONTRACT_OFFER,
} from '@pkgs/billing-root-shared-ts/contract-fixtures';

export const customer = 'ctm_alice';
export const transaction = 'txn_1';
export const when = '2027-01-15T08:00:00.000Z';
export const now = CONTRACT_NOW_MS;
export const paid = {
  id: transaction,
  customer_id: customer,
  status: 'completed',
  currency_code: 'USD',
  details: { totals: { grand_total: '700' } },
  payments: [
    { status: 'failed' },
    { status: 'captured', captured_at: '2027-01-12T08:00:00Z' },
    { status: 'captured', captured_at: when },
  ],
};
export const refund = {
  id: 'adj_1',
  transaction_id: transaction,
  currency_code: 'USD',
  action: 'refund',
  status: 'approved',
  totals: { total: '200' },
  items: [{ item_id: 'item_1', totals: { total: '200' } }],
};
export const subscription = {
  id: 'sub_1',
  customer_id: customer,
  status: 'active',
  updated_at: when,
  current_billing_period: { ends_at: '2027-02-15T08:00:00Z' },
  items: [
    { price: { custom_data: { catalog_price_id: 'subscription_monthly' } } },
  ],
};
export const lines = {
  currency_code: 'USD',
  id: transaction,
  details: {
    totals: { grand_total: '700' },
    line_items: [{ id: 'item_1', totals: { total: '700' } }],
  },
};

type FixtureInput = {
  payments?: readonly unknown[];
  adjustments?: readonly unknown[];
  subscription?: unknown;
  lines?: unknown;
  incomplete?: boolean;
};
function read(
  {
    payments: rows = [paid],
    adjustments = [refund],
    subscription: current = subscription,
    lines: details = lines,
    incomplete,
  }: FixtureInput,
  request: URL
): Response {
  switch (request.pathname) {
    case '/transactions':
      return Response.json({
        data: rows,
        meta: incomplete ? { pagination: { has_more: true, next: null } } : {},
      });
    case '/adjustments':
      return Response.json({ data: adjustments });
    case '/transactions/txn_1':
      return Response.json({ data: details });
    case '/subscriptions/sub_1':
      return current === null
        ? Response.json({ error: {} }, { status: 404 })
        : Response.json({ data: current });
    case '/subscriptions':
      return Response.json({ data: [current] });
    default:
      throw new Error('Unexpected fixture operation ' + request.pathname);
  }
}
export function fixture(input: FixtureInput = {}) {
  const writes: unknown[] = [];
  const reads: URL[] = [];
  const billing = new PaddleMembershipBilling({
    apiKey: 'fixture',
    webhookSecret: 'fixture',
    offer: CONTRACT_OFFER,
    now: () => now,
    origin: 'https://paddle.test',
    fetch: (url, init) =>
      new Promise((resolve) => {
        const request = new URL(
          typeof url === 'string'
            ? url
            : url instanceof URL
              ? url.href
              : url.url
        );
        if (init?.method === 'POST') {
          if (typeof init.body !== 'string')
            throw new Error('Expected string body');
          writes.push({
            path: request.pathname,
            body: JSON.parse(init.body),
          });
          resolve(Response.json({ data: {} }));
          return;
        }
        reads.push(request);
        resolve(read(input, request));
      }),
  });
  return { billing, reads, writes };
}
