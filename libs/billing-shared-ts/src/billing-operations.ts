import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import * as z from 'zod';

export const BILLING_SERIAL_KEY = 'membership';
export const CHECKOUT_ACTION_LIFETIME_MS = 30 * 60_000;
export const PORTAL_ACTION_LIFETIME_MS = 5 * 60_000;
export const BILLING_REQUEST_EXPIRY_MS = 60 * 60_000;

const returnTarget = z.object({
  returnUrl: z.url().refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Return URL must use HTTP or HTTPS'),
});

const providerLanding = z.object({ provider: z.string().min(1) });

const startCheckoutArgs = returnTarget.extend({
  priceKey: z.string().min(1).max(64).optional(),
  currency: z
    .string()
    .regex(/^[a-z]{3}$/, 'Currency must be a lowercase 3-letter ISO code')
    .optional(),
  promotionCode: z.string().min(1).max(128).optional(),
});

export const startCheckout = defineMutation({
  name: 'startCheckout',
  execution: 'server',
  args: startCheckoutArgs,
  result: providerLanding,
  action: { kind: 'open_url', lifetimeMs: CHECKOUT_ACTION_LIFETIME_MS },
  requiresOnline: true,
  expiresAfterMs: BILLING_REQUEST_EXPIRY_MS,
  serializeBy: () => BILLING_SERIAL_KEY,
});

export const openBillingPortal = defineMutation({
  name: 'openBillingPortal',
  execution: 'server',
  args: returnTarget,
  result: providerLanding,
  action: { kind: 'open_url', lifetimeMs: PORTAL_ACTION_LIFETIME_MS },
  requiresOnline: true,
  expiresAfterMs: BILLING_REQUEST_EXPIRY_MS,
});

export const confirmCheckoutReturn = defineMutation({
  name: 'confirmCheckoutReturn',
  execution: 'server',
  args: z.object({
    sessionId: z.string().min(1).max(4096),
    provider: z.string().min(1).max(32).optional(),
  }),
  result: z.object({ confirmed: z.boolean() }),
  requiresOnline: true,
  expiresAfterMs: BILLING_REQUEST_EXPIRY_MS,
  serializeBy: () => BILLING_SERIAL_KEY,
});

export const refreshMembership = defineMutation({
  name: 'refreshMembership',
  execution: 'server',
  args: z.object({}),
  result: z.object({ confirmed: z.boolean() }),
  requiresOnline: true,
  expiresAfterMs: BILLING_REQUEST_EXPIRY_MS,
  serializeBy: () => BILLING_SERIAL_KEY,
});

export const BILLING_OPERATION_REJECTIONS = {
  hasMembership: 'has_membership',
  membershipPending: 'membership_pending',
  customerTaken: 'customer_taken',
  providerUnavailable: 'provider_unavailable',
  notConfigured: 'billing_not_configured',
  noCustomer: 'no_billing_customer',
  accountRequired: 'requires_account',
  providerNoUrl: 'provider_returned_no_url',
} as const;

export type BillingOperationRejection =
  (typeof BILLING_OPERATION_REJECTIONS)[keyof typeof BILLING_OPERATION_REJECTIONS];

export const BILLING_OPERATIONS = [
  startCheckout,
  openBillingPortal,
  confirmCheckoutReturn,
  refreshMembership,
] as const;
