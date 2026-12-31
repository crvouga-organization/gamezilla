import { expect, test } from 'bun:test';
import {
  effectiveAccessPolicy,
  ruleOwnerKey,
} from '@product/permissions-shared/access-rules';
import { offerBenefits } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';

test('entitlement adds a customizable dinosaur and the opt-in badge', () => {
  expect(offerBenefits(DEFAULT_PERMISSION_POLICY)).toEqual([
    PERMISSION.profileCustomizePet,
    PERMISSION.profileShowBadge,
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
      petDesigner: {
        when: { accountId: 'alice' },
        permissions: [PERMISSION.profileCustomizePet],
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
  expect(offerBenefits(policy, { accountId: 'alice' })).toEqual([]);
  expect(offerBenefits(policy, { accountId: 'bob' })).toEqual(
    offerBenefits(DEFAULT_PERMISSION_POLICY)
  );
});
