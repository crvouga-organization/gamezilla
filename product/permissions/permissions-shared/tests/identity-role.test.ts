import { describe, expect, test } from 'bun:test';
import type { AccessInputs } from '@product/permissions-shared/access-facts';
import {
  governingSubscription,
  readSubscriptionSnapshot,
} from '@product/permissions-shared/access-facts';
import { resolveIdentityRole } from '@product/permissions-shared/access-model';
import { ROLE } from '@product/permissions-shared/permission-catalog';

const GRACE_MS = 7 * 24 * 60 * 60 * 1000;

function facts(overrides: Partial<AccessInputs>): AccessInputs {
  return {
    signedIn: true,
    subscription: null,
    nowMs: 1_000,
    graceMs: GRACE_MS,
    confirmedAtMs: null,
    billingEnabled: true,
    ...overrides,
  };
}

describe('governingSubscription', () => {
  const row = (status: string, end: string) => ({
    status,
    current_period_end: end,
    cancel_at_period_end: 0,
    confirmed_at: null,
  });

  test('a live entitlement at one provider outranks a newer ended one at another', () => {
    const snapshot = governingSubscription([
      row('ended', '2026-12-01T00:00:00.000Z'),
      row('active', '2026-10-01T00:00:00.000Z'),
    ]);
    expect(snapshot?.status).toBe('active');
  });

  test('unreadable rows grant nothing and hide nothing', () => {
    expect(
      governingSubscription([row('past_due', '2026-10-01T00:00:00.000Z')])
    ).toBeNull();
    expect(
      governingSubscription([
        row('mystery', '2027-01-01T00:00:00.000Z'),
        row('trialing', '2026-10-01T00:00:00.000Z'),
      ])?.status
    ).toBe('trialing');
  });

  test('no rows, no entitlement', () => {
    expect(governingSubscription([])).toBeNull();
  });
});

describe('readSubscriptionSnapshot', () => {
  test('an absent, blank or unknown status is no subscription', () => {
    expect(readSubscriptionSnapshot(undefined)).toBeNull();
    for (const status of ['', null, 'mystery', 'past_due']) {
      expect(
        readSubscriptionSnapshot({
          status,
          current_period_end: null,
          cancel_at_period_end: null,
          confirmed_at: null,
        })
      ).toBeNull();
    }
  });

  test('an unparsable period end becomes null', () => {
    const snapshot = readSubscriptionSnapshot({
      status: 'active',
      current_period_end: 'not-a-date',
      cancel_at_period_end: 0,
      confirmed_at: null,
    });
    expect(snapshot).toEqual({
      status: 'active',
      currentPeriodEndMs: null,
      cancelAtPeriodEnd: false,
      verifiedAtMs: null,
    });
  });

  test('sqlite 0/1 and postgres booleans both decode', () => {
    const base = {
      status: 'active',
      current_period_end: null,
      confirmed_at: null,
    };
    for (const flag of [1, true]) {
      expect(
        readSubscriptionSnapshot({ ...base, cancel_at_period_end: flag })
          ?.cancelAtPeriodEnd
      ).toBe(true);
    }
    for (const flag of [0, null]) {
      expect(
        readSubscriptionSnapshot({ ...base, cancel_at_period_end: flag })
          ?.cancelAtPeriodEnd
      ).toBe(false);
    }
  });
});

describe('resolveIdentityRole', () => {
  test('signed out is always a guest', () => {
    expect(
      resolveIdentityRole(
        facts({
          signedIn: false,
          subscription: {
            status: 'active',
            currentPeriodEndMs: null,
            cancelAtPeriodEnd: false,
            verifiedAtMs: null,
          },
        })
      )
    ).toBe(ROLE.guest);
  });

  test('signed in without a subscription has the account role', () => {
    expect(resolveIdentityRole(facts({ subscription: null }))).toBe(
      ROLE.account
    );
  });

  test('an active or trialing subscription grants an entitlement', () => {
    for (const status of ['active', 'trialing'] as const) {
      expect(
        resolveIdentityRole(
          facts({
            subscription: {
              status,
              currentPeriodEndMs: null,
              cancelAtPeriodEnd: false,
              verifiedAtMs: null,
            },
          })
        )
      ).toBe(ROLE.entitled);
    }
  });
});

describe('resolveIdentityRole', () => {
  // regression: offline-entitlement-never-expired
  test('a subscriber keeps the entitlement for six offline days, loses it after eight and regains it online', () => {
    const day = 24 * 60 * 60 * 1000;
    const offlineSince = 1_000;
    const subscriber = facts({
      subscription: {
        status: 'trialing',
        currentPeriodEndMs: offlineSince + 7 * day,
        cancelAtPeriodEnd: false,
        verifiedAtMs: null,
      },
      confirmedAtMs: offlineSince,
    });
    expect(
      resolveIdentityRole({ ...subscriber, nowMs: offlineSince + 6 * day })
    ).toBe(ROLE.entitled);
    expect(
      resolveIdentityRole({ ...subscriber, nowMs: offlineSince + 8 * day })
    ).toBe(ROLE.account);
    expect(
      resolveIdentityRole({
        ...subscriber,
        nowMs: offlineSince + 8 * day,
        confirmedAtMs: offlineSince + 8 * day,
      })
    ).toBe(ROLE.entitled);
  });
});

describe('resolveIdentityRole', () => {
  test('an ended subscription keeps the subscription entitlement through the grace window', () => {
    const subscription = {
      status: 'ended',
      currentPeriodEndMs: 1_000,
      cancelAtPeriodEnd: false,
      verifiedAtMs: null,
    } as const;
    expect(
      resolveIdentityRole(facts({ subscription, nowMs: 1_000 + GRACE_MS }))
    ).toBe(ROLE.entitled);
    expect(
      resolveIdentityRole(facts({ subscription, nowMs: 1_000 + GRACE_MS + 1 }))
    ).toBe(ROLE.account);
  });

  test('a delinquent subscription gets the same grace window as an ended one', () => {
    for (const status of ['delinquent', 'ended'] as const) {
      expect(
        resolveIdentityRole(
          facts({
            subscription: {
              status,
              currentPeriodEndMs: 1_000,
              cancelAtPeriodEnd: false,
              verifiedAtMs: null,
            },
            nowMs: 1_000 + GRACE_MS,
          })
        )
      ).toBe(ROLE.entitled);
    }
  });
});

describe('resolveIdentityRole', () => {
  test('an ended subscription without a period end grants no entitlement', () => {
    expect(
      resolveIdentityRole(
        facts({
          subscription: {
            status: 'ended',
            currentPeriodEndMs: null,
            cancelAtPeriodEnd: false,
            verifiedAtMs: null,
          },
        })
      )
    ).toBe(ROLE.account);
  });

  test('an incomplete subscription grants no entitlement even inside its period', () => {
    expect(
      resolveIdentityRole(
        facts({
          subscription: {
            status: 'incomplete',
            currentPeriodEndMs: 1_000 + GRACE_MS,
            cancelAtPeriodEnd: false,
            verifiedAtMs: null,
          },
        })
      )
    ).toBe(ROLE.account);
  });
});
