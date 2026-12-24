import type Stripe from 'stripe';

export const STRIPE_SUBSCRIPTION_CALLBACK_EVENT_TYPES = [
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'charge.refunded',
  'charge.succeeded',
  'charge.dispute.created',
  'charge.dispute.closed',
  'invoice.payment_failed',
] as const satisfies readonly Stripe.WebhookEndpointCreateParams.EnabledEvent[];

export const STRIPE_SUBSCRIPTION_CALLBACK_EVENTS: Readonly<
  Record<string, true>
> = Object.fromEntries(
  STRIPE_SUBSCRIPTION_CALLBACK_EVENT_TYPES.map((type) => [type, true] as const)
);
