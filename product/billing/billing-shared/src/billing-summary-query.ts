import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';
import { PREVIOUS_SUBSCRIPTION_KEY } from './durable-billing-ids';

export const BILLING_EXTERNAL_SOURCE = 'external:billing';
const BILLING_SUMMARY_STALE_MS = 60_000;

const subscriptionRow = z.object({
  provider: z.string().nullable().optional(),
  status: z.string().nullable(),
  price_key: z.string().nullable(),
  currency: z.string().nullable().optional(),
  current_period_end: z.string().nullable(),
  cancel_at_period_end: z.boolean().nullable(),
  credit_cents: z.number().nullable(),
  disputed_at: z.string().nullable().optional(),
  confirmed_at: z.string().nullable(),
});

export const BillingSummary = z.preprocess(
  (row) => {
    if (
      row &&
      typeof row === 'object' &&
      !('subscription' in row) &&
      PREVIOUS_SUBSCRIPTION_KEY in row
    )
      return { ...row, subscription: row[PREVIOUS_SUBSCRIPTION_KEY] };
    return row;
  },
  z.object({
    subscription: subscriptionRow.nullable(),
    confirmedBy: z.enum(['materialized', 'provider']),
    trialEligible: z.boolean().optional(),
  })
);

export type BillingSummaryValue = z.infer<typeof BillingSummary>;

export const billingSummary = defineQuery({
  name: 'billingSummary',
  result: BillingSummary,
  retention: 'essential',
  staleAfterMs: BILLING_SUMMARY_STALE_MS,
  sources: ['billing_subscriptions', BILLING_EXTERNAL_SOURCE],
  prewarm: () => ({}),
  entryChannel: (_params, ctx) => [`user:${ctx.actorId}`],
});
