import * as z from 'zod';

const subscriptionStatus = z.enum([
  'incomplete',
  'trialing',
  'active',
  'delinquent',
  'ended',
]);

export const subscriptionChangeShape = z.object({
  provider: z.string(),
  customerId: z.string(),
  subscriptionId: z.string(),
  offerPriceKey: z.string().nullable(),
  subscription: z.object({
    periodEndMs: z.number().nullable(),
    endsAtPeriodEnd: z.boolean(),
    status: subscriptionStatus,
  }),
  creditCents: z.number().exactOptional(),
  currency: z.string().nullable().exactOptional(),
  unitAmountMinor: z.number().nullable().exactOptional(),
  priceVersion: z.string().nullable().exactOptional(),
  providerPriceId: z.string().nullable().exactOptional(),
  disputedAtMs: z.number().nullable().exactOptional(),
  changedAtMs: z.number().exactOptional(),
});

const subscriptionChangeSchema = subscriptionChangeShape;

export const nullableChangeSchema = subscriptionChangeSchema.nullable();

const startCheckoutResultShape = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('checkout'),
    customerId: z.string(),
    url: z.string(),
  }),
  z.object({
    kind: z.literal('live_subscription'),
    customerId: z.string(),
    change: subscriptionChangeShape,
  }),
]);

export const portalSchema = z.object({ url: z.string() });

export const startCheckoutResultSchema = startCheckoutResultShape;
