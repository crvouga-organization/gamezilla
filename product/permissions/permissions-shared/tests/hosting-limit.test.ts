// regression: space-hosting-limit-unenforced
import { describe, expect, test } from 'bun:test';
import {
  decideLimit,
  resolveUnlockRef,
} from '@platform/policy-shared/decision';
import type { Facts } from '@platform/policy-shared/facts';
import { resolveSubject } from '@platform/policy-shared/resolve';
import { LIMIT } from '@product/permissions-shared/permission-catalog';
import {
  buildPermissionPolicy,
  DEFAULT_PERMISSION_POLICY,
} from '@product/permissions-shared/permission-policy';

const GUEST: Facts = { auth: 'anonymous', membership: 'none' };
const FREE: Facts = { auth: 'verified', membership: 'none' };
const PLUS: Facts = { auth: 'verified', membership: 'active' };

const LIMITED = buildPermissionPolicy({
  usageLimits: { hostedSpaces: { guest: 1, free: 1, paid: 2 } },
});

function hosting(
  facts: Facts,
  held: number,
  policy = DEFAULT_PERMISSION_POLICY
) {
  return decideLimit(
    policy,
    resolveSubject(policy, facts),
    LIMIT.hostedSpaces,
    held
  );
}

describe('hosting limit', () => {
  test('guests, free accounts and members can host more spaces by default', () => {
    for (const facts of [GUEST, FREE, PLUS]) {
      for (const held of [0, 1, 2, 100]) {
        expect(hosting(facts, held)).toEqual({
          allowed: true,
          policyVersion: DEFAULT_PERMISSION_POLICY.version ?? '0',
        });
      }
    }
  });

  test('a configured cap directs hosts to usage and a stopped space frees a place', () => {
    for (const [facts, cap] of [
      [GUEST, 1],
      [FREE, 1],
      [PLUS, 2],
    ] as const) {
      expect(hosting(facts, cap - 1, LIMITED).allowed).toBe(true);
      const decision = hosting(facts, cap, LIMITED);
      expect(decision).toMatchObject({
        allowed: false,
        reason: 'limit_reached',
        limit: cap,
      });
      expect(
        resolveUnlockRef(LIMITED, decision.unlockRef ?? '')?.ctaTarget
      ).toBe('usage');
    }
  });
});
