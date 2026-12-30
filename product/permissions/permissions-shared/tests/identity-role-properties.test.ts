import { describe, expect, test } from 'bun:test';
import type { SubscriptionStatus } from '@platform/payments-shared/subscription';
import { assertProperty } from '@platform/property-shared/assert-property';
import type {
  AccessInputs,
  SubscriptionSnapshot,
} from '@product/permissions-shared/access-facts';
import { readSubscriptionSnapshot } from '@product/permissions-shared/access-facts';
import { resolveIdentityRole } from '@product/permissions-shared/access-model';
import { ROLE } from '@product/permissions-shared/permission-catalog';
import fc from 'fast-check';

const PARAMS = { seed: 424_242, numRuns: 400 } as const;
const DAY = 86_400_000;
const T0 = Date.parse('2026-01-01T00:00:00.000Z');

const statusArb = fc.constantFrom<SubscriptionStatus>(
  'incomplete',
  'trialing',
  'active',
  'delinquent',
  'ended'
);
const msArb = fc.integer({ min: T0, max: T0 + 800 * DAY });
const graceArb = fc.integer({ min: 0, max: 30 * DAY });

const snapshotArb: fc.Arbitrary<SubscriptionSnapshot> = fc.record({
  status: statusArb,
  currentPeriodEndMs: fc.option(msArb, { nil: null }),
  cancelAtPeriodEnd: fc.boolean(),
  verifiedAtMs: fc.option(msArb, { nil: null }),
});

const factsArb: fc.Arbitrary<AccessInputs> = fc.record({
  signedIn: fc.boolean(),
  subscription: fc.option(snapshotArb, { nil: null }),
  nowMs: msArb,
  graceMs: graceArb,
  confirmedAtMs: fc.option(msArb, { nil: null }),
  billingEnabled: fc.boolean(),
});

describe('identity role resolver properties', () => {
  test('signed out is always a guest; a guest is always signed out', () => {
    assertProperty(
      'signed out is always a guest; a guest is always signed out',
      fc.property(factsArb, (facts) => {
        const role = resolveIdentityRole(facts);
        expect(role === ROLE.guest).toBe(!facts.signedIn);
      }),
      PARAMS
    );
  });

  test('the entitlement role requires a signed-in account with a confirmed subscription', () => {
    assertProperty(
      'the entitlement role requires a signed-in account with a confirmed subscription',
      fc.property(factsArb, (facts) => {
        if (resolveIdentityRole(facts) !== ROLE.entitled) return;
        expect(facts.signedIn).toBe(true);
        expect(facts.subscription).not.toBeNull();
      }),
      PARAMS
    );
  });

  test('an incomplete entitlement never grants', () => {
    assertProperty(
      'an incomplete entitlement never grants',
      fc.property(factsArb, snapshotArb, (facts, snapshot) => {
        const subscription = { ...snapshot, status: 'incomplete' as const };
        expect(resolveIdentityRole({ ...facts, subscription })).not.toBe(
          ROLE.entitled
        );
      }),
      PARAMS
    );
  });
});

describe('identity role resolver properties', () => {
  test('a status outside our vocabulary reads as no entitlement', () => {
    const known = new Set([
      'incomplete',
      'trialing',
      'active',
      'delinquent',
      'ended',
    ]);
    assertProperty(
      'a status outside our vocabulary reads as no entitlement',
      fc.property(
        fc.string().filter((s) => !known.has(s)),
        fc.option(fc.string(), { nil: null }),
        (status, end) => {
          expect(
            readSubscriptionSnapshot({
              status,
              current_period_end: end,
              cancel_at_period_end: 1,
              confirmed_at: null,
            })
          ).toBeNull();
        }
      ),
      PARAMS
    );
  });

  test('for one row, access is monotone in time: once lost, never regained', () => {
    assertProperty(
      'for one row, access is monotone in time: once lost, never regained',
      fc.property(factsArb, msArb, msArb, (facts, a, b) => {
        const [early, late] = a <= b ? [a, b] : [b, a];
        const grantedLate =
          resolveIdentityRole({ ...facts, nowMs: late }) === ROLE.entitled;
        const grantedEarly =
          resolveIdentityRole({ ...facts, nowMs: early }) === ROLE.entitled;
        if (grantedLate) expect(grantedEarly).toBe(true);
      }),
      PARAMS
    );
  });
});

describe('identity role resolver properties', () => {
  test('delinquent and ended grant exactly through end + grace, inclusive', () => {
    assertProperty(
      'delinquent and ended grant exactly through end + grace, inclusive',
      fc.property(
        fc.constantFrom<SubscriptionStatus>('delinquent', 'ended'),
        msArb,
        graceArb,
        fc.boolean(),
        (status, end, graceMs, cancelAtPeriodEnd) => {
          const base: AccessInputs = {
            signedIn: true,
            subscription: {
              status,
              currentPeriodEndMs: end,
              cancelAtPeriodEnd,
              verifiedAtMs: null,
            },
            nowMs: end + graceMs,
            graceMs,
            confirmedAtMs: null,
            billingEnabled: true,
          };
          expect(resolveIdentityRole(base)).toBe(ROLE.entitled);
          expect(
            resolveIdentityRole({ ...base, nowMs: end + graceMs + 1 })
          ).toBe(ROLE.account);
        }
      ),
      PARAMS
    );
  });
});

describe('identity role resolver properties', () => {
  test('a subscriber unconfirmed for longer than grace grants no entitlement, whatever the row says', () => {
    assertProperty(
      'a subscriber unconfirmed for longer than grace grants no entitlement, whatever the row says',
      fc.property(
        fc.constantFrom<SubscriptionStatus>('active', 'trialing'),
        msArb,
        graceArb,
        (status, confirmedAtMs, graceMs) => {
          const base: AccessInputs = {
            signedIn: true,
            subscription: {
              status,
              currentPeriodEndMs: null,
              cancelAtPeriodEnd: false,
              verifiedAtMs: null,
            },
            nowMs: confirmedAtMs + graceMs,
            graceMs,
            confirmedAtMs,
            billingEnabled: true,
          };
          expect(resolveIdentityRole(base)).toBe(ROLE.entitled);
          expect(
            resolveIdentityRole({ ...base, nowMs: confirmedAtMs + graceMs + 1 })
          ).toBe(ROLE.account);
        }
      ),
      PARAMS
    );
  });
});

describe('identity role resolver properties', () => {
  test('the cancel flag never changes the role', () => {
    assertProperty(
      'the cancel flag never changes the role',
      fc.property(factsArb, snapshotArb, (facts, snapshot) => {
        const with_ = {
          ...facts,
          subscription: { ...snapshot, cancelAtPeriodEnd: true },
        };
        const without = {
          ...facts,
          subscription: { ...snapshot, cancelAtPeriodEnd: false },
        };
        expect(resolveIdentityRole(with_)).toBe(resolveIdentityRole(without));
      }),
      PARAMS
    );
  });

  test('a longer grace window never takes access away', () => {
    assertProperty(
      'a longer grace window never takes access away',
      fc.property(factsArb, graceArb, (facts, extra) => {
        if (resolveIdentityRole(facts) !== ROLE.entitled) return;
        expect(
          resolveIdentityRole({ ...facts, graceMs: facts.graceMs + extra })
        ).toBe(ROLE.entitled);
      }),
      PARAMS
    );
  });
});
