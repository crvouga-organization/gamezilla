import type { Facts } from '@platform/policy-shared/facts';
import type { PolicyVersion } from '@platform/policy-shared/policy';
import { decideGrant } from '@product/permissions-shared/decide-for-actor';
import {
  type AppLimit,
  type AppPolicyKey,
  MEMBERSHIP_BENEFITS,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';

export type MembershipBenefit = (typeof MEMBERSHIP_BENEFITS)[number];

export function membershipBenefits(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  facts: Facts = {}
): readonly MembershipBenefit[] {
  const actorId =
    typeof facts['accountId'] === 'string' ? facts['accountId'] : '';
  const preview = (
    key: MembershipBenefit | typeof PERMISSION.billingSubscribe,
    member: boolean
  ) =>
    decideGrant({
      policy,
      actorId,
      key,
      scope:
        key === PERMISSION.spacesApplyTheme
          ? { spacePresence: 'host' }
          : { person: { relation: 'self' } },
      facts: {
        ...facts,
        auth: 'verified',
        membership: member ? 'active' : 'none',
        subscription: member ? 'live' : 'none',
      },
    });
  if (
    facts['auth'] === 'anonymous' &&
    !preview(PERMISSION.billingSubscribe, false).allowed
  )
    return [];
  return MEMBERSHIP_BENEFITS.filter(
    (key) => preview(key, true).allowed && !preview(key, false).allowed
  );
}
