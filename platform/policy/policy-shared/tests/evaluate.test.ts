import { describe, expect, test } from 'bun:test';
import type { RoleId } from '@platform/policy-shared/catalog';
import { defineCatalog } from '@platform/policy-shared/catalog';
import { can, checkLimit } from '@platform/policy-shared/evaluate';
import type { PermissionPolicy } from '@platform/policy-shared/policy';
import { definePolicy } from '@platform/policy-shared/policy';
import { permissionsOf } from '@platform/policy-shared/resolve';
import { createSubject } from '@platform/policy-shared/subject';

const PERMISSION = defineCatalog({
  friendsUse: 'friends:use',
  puzzlesPlay: 'puzzles:play',
  puzzlesCustomizeFeed: 'puzzles:customize-feed',
});
const LIMIT = defineCatalog({
  puzzlesPerDay: 'puzzles:per-day',
  hostedSpaces: 'spaces:hosted',
});
const ROLE = defineCatalog({
  guest: 'identity:guest',
  account: 'identity:account',
  withEntitlement: 'identity:entitled',
});

const POLICY = definePolicy<
  (typeof PERMISSION)[keyof typeof PERMISSION],
  (typeof LIMIT)[keyof typeof LIMIT]
>({
  roles: {
    [ROLE.guest]: {
      permissions: [PERMISSION.puzzlesPlay],
      limits: { [LIMIT.puzzlesPerDay]: 20, [LIMIT.hostedSpaces]: null },
    },
    [ROLE.account]: {
      permissions: [
        PERMISSION.friendsUse,
        PERMISSION.puzzlesPlay,
        PERMISSION.puzzlesCustomizeFeed,
      ],
      limits: { [LIMIT.puzzlesPerDay]: null, [LIMIT.hostedSpaces]: 1 },
    },
    [ROLE.withEntitlement]: {
      permissions: [
        PERMISSION.friendsUse,
        PERMISSION.puzzlesPlay,
        PERMISSION.puzzlesCustomizeFeed,
      ],
      limits: { [LIMIT.puzzlesPerDay]: null, [LIMIT.hostedSpaces]: null },
    },
  },
});

const EVERY_ROLE: readonly RoleId[] = Object.values(ROLE);

describe('can', () => {
  test('grants and denies per role, additively', () => {
    expect(
      can(POLICY, createSubject([ROLE.guest]), PERMISSION.friendsUse)
    ).toEqual({ allowed: false, grantedBy: [] });
    expect(
      can(POLICY, createSubject([ROLE.account]), PERMISSION.friendsUse)
    ).toEqual({ allowed: true, grantedBy: [ROLE.account] });
  });

  test('a different role changes the answer with no engine change', () => {
    const subject = createSubject([ROLE.guest]);
    expect(can(POLICY, subject, PERMISSION.puzzlesPlay).allowed).toBe(true);
    expect(can(POLICY, subject, PERMISSION.puzzlesCustomizeFeed).allowed).toBe(
      false
    );
  });

  test('grantedBy lists only the roles that declare it directly', () => {
    const decision = can(
      POLICY,
      createSubject([ROLE.account]),
      PERMISSION.friendsUse
    );
    expect(decision.grantedBy).toEqual([ROLE.account]);
  });

  test('adding roles never removes a permission (monotonicity)', () => {
    for (const role of EVERY_ROLE) {
      const alone = permissionsOf(POLICY, createSubject([role]));
      const withAll = permissionsOf(POLICY, createSubject(EVERY_ROLE));
      for (const permission of alone) {
        expect(withAll.has(permission)).toBe(true);
      }
    }
  });
});

describe('checkLimit', () => {
  test('a counted cap is exclusive', () => {
    expect(
      checkLimit(POLICY, createSubject([ROLE.guest]), LIMIT.puzzlesPerDay, 19)
    ).toEqual({ allowed: true, limit: 20, remaining: 1 });
    expect(
      checkLimit(POLICY, createSubject([ROLE.guest]), LIMIT.puzzlesPerDay, 20)
    ).toEqual({ allowed: false, limit: 20, remaining: 0 });
  });

  test('a paid person never hits a usage limit', () => {
    expect(
      checkLimit(
        POLICY,
        createSubject([ROLE.withEntitlement]),
        LIMIT.puzzlesPerDay,
        1_000_000
      )
    ).toEqual({ allowed: true, limit: null, remaining: null });
  });
});

describe('checkLimit usage bounds', () => {
  test('remaining never goes negative', () => {
    const verdict = checkLimit(
      POLICY,
      createSubject([ROLE.guest]),
      LIMIT.puzzlesPerDay,
      1_000
    );
    expect(verdict.allowed).toBe(false);
    expect(verdict.remaining).toBe(0);
  });

  test('an undeclared limit key is unlimited', () => {
    expect(
      checkLimit(POLICY, createSubject([ROLE.account]), 'nothing:here', 99)
    ).toEqual({ allowed: true, limit: null, remaining: null });
  });
});

describe('checkLimit determinism', () => {
  test('the same inputs always give the same verdict (purity)', () => {
    const first = checkLimit(
      POLICY,
      createSubject([ROLE.account]),
      LIMIT.hostedSpaces,
      1
    );
    const second = checkLimit(
      POLICY,
      createSubject([ROLE.account]),
      LIMIT.hostedSpaces,
      1
    );
    expect(first).toEqual(second);
    expect(first).toEqual({ allowed: false, limit: 1, remaining: 0 });
  });

  test('a changed cap changes the verdict with no engine change', () => {
    const changed: PermissionPolicy = {
      roles: {
        ...POLICY.roles,
        [ROLE.account]: {
          ...POLICY.roles[ROLE.account],
          limits: { [LIMIT.hostedSpaces]: 5 },
        },
      },
    };
    expect(
      checkLimit(changed, createSubject([ROLE.account]), LIMIT.hostedSpaces, 4)
        .allowed
    ).toBe(true);
    expect(
      checkLimit(POLICY, createSubject([ROLE.account]), LIMIT.hostedSpaces, 4)
        .allowed
    ).toBe(false);
  });
});
