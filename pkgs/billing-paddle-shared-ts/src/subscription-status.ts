import type { SubscriptionStatus } from '@pkgs/billing-root-shared-ts/subscription';

export function subscriptionStatusOf(paddleStatus: string): SubscriptionStatus {
  switch (paddleStatus) {
    case 'trialing':
      return 'trialing';
    case 'active':
      return 'active';
    case 'past_due':
      return 'delinquent';
    case 'paused':
    case 'canceled':
      return 'ended';
    default:
      return 'ended';
  }
}
