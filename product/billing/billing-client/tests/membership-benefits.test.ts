import { expect, test } from 'bun:test';
import { membershipBenefits } from '@product/billing-client/membership-benefits';
import {
  effectiveMembershipPolicy,
  ruleOwnerKey,
} from '@product/permissions-shared/membership-rules';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';

test('membership adds the opt-in badge, personal themes and themes for hosted spaces', () => {
  expect(membershipBenefits(DEFAULT_PERMISSION_POLICY)).toEqual([
    PERMISSION.profileShowMembershipBadge,
    PERMISSION.profileApplyTheme,
    PERMISSION.spacesApplyTheme,
  ]);
});

test('pausing sales removes the guest preview but keeps the existing member’s benefits', () => {
  const { policy } = effectiveMembershipPolicy(
    DEFAULT_PERMISSION_POLICY,
    [
      {
        id: ruleOwnerKey(null),
        revision: 1,
        settings: { [PERMISSION.billingSubscribe]: { value: false } },
      },
    ],
    null,
    0
  );
  expect(membershipBenefits(policy, { auth: 'anonymous' })).toEqual([]);
  expect(
    membershipBenefits(policy, { auth: 'verified', membership: 'active' })
  ).toEqual(membershipBenefits(DEFAULT_PERMISSION_POLICY));
});

test('the offer omits a blocked perk and one the account already receives for free', () => {
  const policy = {
    ...DEFAULT_PERMISSION_POLICY,
    roles: {
      ...DEFAULT_PERMISSION_POLICY.roles,
      personalThemes: {
        when: { accountId: 'alice' },
        permissions: [PERMISSION.profileApplyTheme],
      },
    },
    restrictions: {
      ...DEFAULT_PERMISSION_POLICY.restrictions,
      hideBadge: {
        when: { accountId: 'alice' },
        deny: [PERMISSION.profileShowMembershipBadge],
      },
    },
  };
  expect(membershipBenefits(policy, { accountId: 'alice' })).toEqual([
    PERMISSION.spacesApplyTheme,
  ]);
  expect(membershipBenefits(policy, { accountId: 'bob' })).toEqual(
    membershipBenefits(DEFAULT_PERMISSION_POLICY)
  );
});
