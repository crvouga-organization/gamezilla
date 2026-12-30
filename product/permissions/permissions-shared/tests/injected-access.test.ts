import { expect, test } from 'bun:test';
import { permissionFacts } from '../src/access-facts';
import { effectiveAccessPolicy, ruleOwnerKey } from '../src/access-rules';
import { decideGrant, offerBenefits } from '../src/decide-for-actor';
import { parsePermissionPolicy } from '../src/parse-permission-policy';
import {
  type AppPermission,
  PERMISSION,
  ROLE,
} from '../src/permission-catalog';
import { buildPermissionPolicy } from '../src/permission-policy';

const identity = {
  signedIn: true,
  accountId: 'alice',
  entitled: false,
  outstandingPurchase: false,
  billingEnabled: true,
};
const regular = permissionFacts(identity);
const entitled = permissionFacts({ ...identity, entitled: true });
const active = permissionFacts({
  ...identity,
  entitled: true,
  outstandingPurchase: true,
});
const guest = permissionFacts({ ...identity, signedIn: false });

function allowed(
  policy: ReturnType<typeof buildPermissionPolicy>,
  key: AppPermission,
  facts = regular
) {
  return decideGrant({ policy, key, facts, actorId: 'alice' }).allowed;
}

test('checkout can operate without granting any feature', () => {
  const policy = buildPermissionPolicy({
    access: {
      grants: {
        badge: 'manual',
        spaceTheme: 'manual',
        profileTheme: 'manual',
      },
    },
  });
  expect(offerBenefits(policy)).toEqual([]);
  expect(allowed(policy, PERMISSION.billingSubscribe)).toBe(true);
  expect(allowed(policy, PERMISSION.billingSubscribe, active)).toBe(false);
  expect(allowed(policy, PERMISSION.profileShowBadge, active)).toBe(false);
  expect(allowed(policy, PERMISSION.profileApplyTheme, active)).toBe(false);
  expect(allowed(policy, PERMISSION.billingSubscribe, guest)).toBe(false);
});

test('a deployment without checkout grants features independently and preserves billing recovery', () => {
  const policy = parsePermissionPolicy(
    JSON.stringify(
      buildPermissionPolicy({
        access: {
          checkout: false,
          grants: {
            badge: 'manual',
            spaceTheme: 'account',
            profileTheme: 'account',
          },
        },
      })
    )
  );
  for (const facts of [regular, entitled, active]) {
    expect(allowed(policy, PERMISSION.profileApplyTheme, facts)).toBe(true);
    expect(allowed(policy, PERMISSION.profileShowBadge, facts)).toBe(false);
    expect(allowed(policy, PERMISSION.billingSubscribe, facts)).toBe(false);
    expect(allowed(policy, PERMISSION.adminAccess, facts)).toBe(false);
  }
  expect(allowed(policy, PERMISSION.profileApplyTheme, guest)).toBe(false);
  expect(allowed(policy, PERMISSION.billingView, guest)).toBe(false);
  expect(allowed(policy, PERMISSION.billingView)).toBe(false);
  expect(allowed(policy, PERMISSION.billingView, active)).toBe(true);
  expect(allowed(policy, PERMISSION.billingManage, active)).toBe(true);
  const host = {
    policy,
    actorId: 'alice',
    key: PERMISSION.spacesApplyTheme,
    facts: regular,
  };
  expect(decideGrant(host).allowed).toBe(false);
  expect(
    decideGrant({ ...host, scope: { spacePresence: 'host' } }).allowed
  ).toBe(true);
  expect(
    decideGrant({
      ...host,
      scope: { spacePresence: 'host', spaceInControl: false },
    }).allowed
  ).toBe(false);
  const row = {
    id: ruleOwnerKey('alice'),
    owner_id: 'alice',
    revision: 1,
    settings: {
      [PERMISSION.profileShowBadge]: { value: true, expiresAtMs: 20 },
      [PERMISSION.billingSubscribe]: { value: true },
    },
  };
  const at = (time: number) =>
    effectiveAccessPolicy(policy, [row], 'alice', time).policy;
  expect(allowed(at(10), PERMISSION.profileShowBadge)).toBe(true);
  expect(allowed(at(10), PERMISSION.billingSubscribe)).toBe(false);
  expect(allowed(at(20), PERMISSION.profileShowBadge)).toBe(false);
});

test('an entitlement can exist independently of an outstanding purchase', () => {
  const policy = buildPermissionPolicy({
    access: {
      grants: {
        badge: 'entitled',
        profileTheme: 'account',
        spaceTheme: 'manual',
      },
    },
  });
  expect(offerBenefits(policy)).toEqual([PERMISSION.profileShowBadge]);
  expect(allowed(policy, PERMISSION.profileShowBadge, entitled)).toBe(true);
  expect(allowed(policy, PERMISSION.billingSubscribe, entitled)).toBe(true);
});

test('cached policies including historical predicates keep their original scope', () => {
  const current = buildPermissionPolicy();
  const legacy = {
    ...current,
    roles: {
      'plan:guest': current.roles[ROLE.guest],
      'plan:free': current.roles[ROLE.account],
      'plan:paid': {
        when: { auth: 'verified', membership: 'active' },
        permissions: [PERMISSION.profileShowBadge],
      },
    },
  };
  const policy = parsePermissionPolicy({ ...legacy, history: [legacy] });
  expect(Object.keys(policy.roles).sort()).toEqual(
    [ROLE.guest, ROLE.account, ROLE.entitled].sort()
  );
  expect(policy.history?.[0]?.roles[ROLE.entitled]?.when).toEqual({
    auth: 'verified',
    entitlement: 'active',
  });
  expect(allowed(policy, PERMISSION.profileShowBadge, active)).toBe(true);
  expect(allowed(policy, PERMISSION.profileShowBadge)).toBe(false);
});
