export const PREVIOUS_SUBSCRIPTION_KEY = 'membership';
export const SUBSCRIPTION_DELIVERY = {
  discover: 'billing-membership-discovery',
  recheck: 'billing-membership-recheck',
  shown: 'billing-membership-shown',
  close: 'billing-close-deleted-membership',
  closeMessage: 'close-membership',
} as const;
export const OFFER_WELCOME_STORAGE = {
  codec: 'billing.plus-welcome/value',
  seen: 'billing.plus-welcome/seen',
} as const;
