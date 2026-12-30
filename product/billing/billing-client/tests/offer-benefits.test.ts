import { expect, test } from 'bun:test';
import {
  effectiveAccessPolicy,
  ruleOwnerKey,
} from '@product/permissions-shared/access-rules';
import { offerBenefits } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';

test('entitlement adds the opt-in badge, personal themes and themes for hosted spaces', () => {
  expect(offerBenefits(DEFAULT_PERMISSION_POLICY)).toEqual([
    PERMISSION.profileShowBadge,
    PERMISSION.profileApplyTheme,
    PERMISSION.spacesApplyTheme,
  ]);
});

test('pausing sales removes the guest preview but keeps the existing subscriber’s benefits', () => {
  const { policy } = effectiveAccessPolicy(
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
  expect(offerBenefits(policy, { auth: 'anonymous' })).toEqual([]);
  expect(
    offerBenefits(policy, { auth: 'verified', entitlement: 'active' })
  ).toEqual(offerBenefits(DEFAULT_PERMISSION_POLICY));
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
        deny: [PERMISSION.profileShowBadge],
      },
    },
  };
  expect(offerBenefits(policy, { accountId: 'alice' })).toEqual([
    PERMISSION.spacesApplyTheme,
  ]);
  expect(offerBenefits(policy, { accountId: 'bob' })).toEqual(
    offerBenefits(DEFAULT_PERMISSION_POLICY)
  );
});
