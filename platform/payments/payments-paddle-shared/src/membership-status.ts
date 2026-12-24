import type { MembershipStatus } from '@platform/payments-shared/membership';

export function membershipStatusOf(paddleStatus: string): MembershipStatus {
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
