import { describe, expect, test } from 'bun:test';
import type {
  SubscriptionReading,
  SubscriptionStanding,
} from '@platform/payments-shared/precedence';
import {
  governingSubscription,
  outranksSubscription,
  readSubscriptionStatus,
  subscriptionConfirmation,
  subscriptionConfirmationChangesAtMs,
  subscriptionEntitlementEndsAtMs,
  subscriptionGrantsEntitlement,
} from '@platform/payments-shared/precedence';
import type { SubscriptionStatus } from '@platform/payments-shared/subscription';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';

const STATUSES: readonly (SubscriptionStatus | null)[] = [
  'active',
  'trialing',
  'delinquent',
  'incomplete',
  'ended',
  null,
];

const standing = fc.record({
  status: fc.constantFrom(...STATUSES),
  periodEndMs: fc.option(fc.integer({ min: 0, max: 1_000 }), { nil: null }),
});

const self = (s: SubscriptionStanding) => s;

const untracked = (s: SubscriptionStanding): SubscriptionReading => ({
  ...s,
  verifiedAtMs: null,
});

const reading = fc.record({
  status: fc.constantFrom(...STATUSES),
  periodEndMs: fc.option(fc.integer({ min: 0, max: 1_000 }), { nil: null }),
  verifiedAtMs: fc.option(fc.integer({ min: 0, max: 2_000 }), { nil: null }),
});

describe('governingSubscription', () => {
  test('a live subscription at one provider outranks an ended one at another', () => {
    const endedLate = { status: 'ended' as const, periodEndMs: 900 };
    const live = { status: 'active' as const, periodEndMs: 100 };
    expect(governingSubscription([endedLate, live], self)).toBe(live);
    expect(governingSubscription([live, endedLate], self)).toBe(live);
  });

  test('paid outranks a trial, whatever the order', () => {
    const trial = { status: 'trialing' as const, periodEndMs: null };
    const paid = { status: 'active' as const, periodEndMs: null };
    expect(governingSubscription([trial, paid], self)).toBe(paid);
    expect(governingSubscription([paid, trial], self)).toBe(paid);
  });

  test('none of an empty list', () => {
    expect(governingSubscription([], self)).toBeNull();
  });

  test('the answer does not depend on row order, up to full ties', () => {
    assertProperty(
      'the answer does not depend on row order, up to full ties',
      fc.property(
        fc.array(standing, { minLength: 1, maxLength: 6 }),
        (rows) => {
          const forward = governingSubscription(rows, self);
          const backward = governingSubscription([...rows].reverse(), self);
          expect(forward).toEqual(backward);
        }
      ),
      { numRuns: 1000 }
    );
  });

  test('nothing in the list outranks the answer', () => {
    assertProperty(
      'nothing in the list outranks the answer',
      fc.property(
        fc.array(standing, { minLength: 1, maxLength: 6 }),
        (rows) => {
          const best = governingSubscription(rows, self);
          if (best === null) throw new Error('non-empty list');
          for (const row of rows) {
            expect(outranksSubscription(row, best)).toBe(false);
          }
        }
      ),
      { numRuns: 1000 }
    );
  });
});

describe('readSubscriptionStatus', () => {
  test('reads our words and nothing else', () => {
    for (const status of STATUSES) {
      if (status !== null) expect(readSubscriptionStatus(status)).toBe(status);
    }
    for (const other of ['past_due', 'canceled', '', null, undefined]) {
      expect(readSubscriptionStatus(other)).toBeNull();
    }
  });
});

describe('subscriptionGrantsEntitlement', () => {
  const at = { nowMs: 1_000, graceMs: 100, confirmedAtMs: null };

  test('active and trialing grant whatever the period says', () => {
    for (const status of ['active', 'trialing'] as const) {
      expect(
        subscriptionGrantsEntitlement(
          untracked({ status, periodEndMs: null }),
          at
        )
      ).toBe(true);
      expect(
        subscriptionGrantsEntitlement(untracked({ status, periodEndMs: 0 }), at)
      ).toBe(true);
    }
  });

  test('delinquent and ended grant until period end plus grace', () => {
    for (const status of ['delinquent', 'ended'] as const) {
      expect(
        subscriptionGrantsEntitlement(
          untracked({ status, periodEndMs: 900 }),
          at
        )
      ).toBe(true);
      expect(
        subscriptionGrantsEntitlement(
          untracked({ status, periodEndMs: 899 }),
          at
        )
      ).toBe(false);
      expect(
        subscriptionGrantsEntitlement(
          untracked({ status, periodEndMs: null }),
          at
        )
      ).toBe(false);
    }
  });
});

describe('subscriptionGrantsEntitlement', () => {
  const at = { nowMs: 1_000, graceMs: 100, confirmedAtMs: null };

  test('nothing grants once the subscription went unconfirmed past grace', () => {
    for (const status of [
      'active',
      'trialing',
      'delinquent',
      'ended',
    ] as const) {
      const standing = untracked({ status, periodEndMs: 1_000 });
      expect(
        subscriptionGrantsEntitlement(standing, { ...at, confirmedAtMs: 900 })
      ).toBe(true);
      expect(
        subscriptionGrantsEntitlement(standing, { ...at, confirmedAtMs: 899 })
      ).toBe(false);
    }
  });

  test('access lapses at the earlier of period end and confirmation, plus grace', () => {
    expect(
      subscriptionEntitlementEndsAtMs(
        untracked({ status: 'trialing', periodEndMs: 5_000 }),
        { ...at, confirmedAtMs: 950 }
      )
    ).toBe(1_051);
    expect(
      subscriptionEntitlementEndsAtMs(
        untracked({ status: 'ended', periodEndMs: 920 }),
        { ...at, confirmedAtMs: 1_000 }
      )
    ).toBe(1_021);
    expect(
      subscriptionEntitlementEndsAtMs(
        untracked({ status: 'active', periodEndMs: 920 }),
        at
      )
    ).toBeNull();
    expect(
      subscriptionEntitlementEndsAtMs(
        untracked({ status: 'ended', periodEndMs: null }),
        at
      )
    ).toBeNull();
  });
});

describe('subscriptionGrantsEntitlement', () => {
  const at = { nowMs: 1_000, graceMs: 100, confirmedAtMs: null };

  test('lapse time agrees with the access answer', () => {
    assertProperty(
      'lapse time agrees with the access answer',
      fc.property(
        reading,
        fc.integer({ min: 0, max: 2_000 }),
        fc.option(fc.integer({ min: 0, max: 2_000 }), { nil: null }),
        (s, nowMs, confirmedAtMs) => {
          const moment = { nowMs, graceMs: 100, confirmedAtMs };
          const lapses = subscriptionEntitlementEndsAtMs(s, moment);
          if (lapses === null) return;
          expect(subscriptionGrantsEntitlement(s, moment)).toBe(true);
          expect(
            subscriptionGrantsEntitlement(s, { ...moment, nowMs: lapses - 1 })
          ).toBe(true);
          expect(
            subscriptionGrantsEntitlement(s, { ...moment, nowMs: lapses })
          ).toBe(false);
        }
      )
    );
  });

  test('incomplete and unreadable never grant', () => {
    assertProperty(
      'incomplete and unreadable never grant',
      fc.property(reading, (s) => {
        if (s.status !== 'incomplete' && s.status !== null) return;
        expect(subscriptionGrantsEntitlement(s, at)).toBe(false);
      })
    );
  });
});

const DAY = 86_400_000;
const confirmationGrace = { graceMs: 7 * DAY, confirmedAtMs: null };
const confirmationAt = (nowMs: number) => ({ ...confirmationGrace, nowMs });
const renewing = fc.constantFrom('active' as const, 'trialing' as const);
const liveReading = fc.record({
  status: renewing,
  periodEndMs: fc.option(fc.integer({ min: 0, max: 60 * DAY }), {
    nil: null,
  }),
  verifiedAtMs: fc.integer({ min: 0, max: 60 * DAY }),
});

describe('subscriptionConfirmation', () => {
  const subscription: SubscriptionReading = {
    status: 'active',
    periodEndMs: 10 * DAY,
    verifiedAtMs: 2 * DAY,
  };

  test('a short time without a provider reading keeps the subscription entitlement, a long one stops it', () => {
    expect(
      subscriptionConfirmation(subscription, confirmationAt(11 * DAY))
    ).toBe('confirmed');
    expect(
      subscriptionGrantsEntitlement(subscription, confirmationAt(11 * DAY))
    ).toBe(true);
    expect(
      subscriptionConfirmation(subscription, confirmationAt(16 * DAY))
    ).toBe('stale');
    expect(
      subscriptionGrantsEntitlement(subscription, confirmationAt(16 * DAY))
    ).toBe(true);
    expect(
      subscriptionConfirmation(subscription, confirmationAt(18 * DAY))
    ).toBe('unverified');
    expect(
      subscriptionGrantsEntitlement(subscription, confirmationAt(18 * DAY))
    ).toBe(false);
  });

  test('the next provider reading grants a subscription entitlement back at once', () => {
    const reread = { ...subscription, verifiedAtMs: 18 * DAY };
    expect(subscriptionConfirmation(reread, confirmationAt(18 * DAY))).toBe(
      'confirmed'
    );
    expect(
      subscriptionGrantsEntitlement(reread, confirmationAt(18 * DAY))
    ).toBe(true);
  });

  test('a subscription never read is unknown and grants nothing', () => {
    const never = { status: null, periodEndMs: null, verifiedAtMs: null };
    expect(subscriptionConfirmation(never, confirmationAt(0))).toBe('unknown');
    expect(subscriptionGrantsEntitlement(never, confirmationAt(0))).toBe(false);
  });
});

describe('subscriptionConfirmation', () => {
  test('a renewing subscription grants exactly while it is not unverified', () => {
    assertProperty(
      'a renewing subscription grants exactly while it is not unverified',
      fc.property(
        liveReading,
        fc.integer({ min: 0, max: 90 * DAY }),
        (r, nowMs) => {
          expect(subscriptionGrantsEntitlement(r, confirmationAt(nowMs))).toBe(
            subscriptionConfirmation(r, confirmationAt(nowMs)) !== 'unverified'
          );
        }
      )
    );
  });

  test('no provider reading within grace past the last verified moment never revokes', () => {
    assertProperty(
      'no provider reading within grace past the last verified moment never revokes',
      fc.property(
        liveReading,
        fc.integer({ min: 0, max: 7 * DAY }),
        (r, sinceMs) => {
          const through = Math.max(r.verifiedAtMs, r.periodEndMs ?? 0);
          expect(
            subscriptionGrantsEntitlement(r, confirmationAt(through + sinceMs))
          ).toBe(true);
        }
      )
    );
  });

  test('a provider reading at any moment restores a renewing subscription', () => {
    assertProperty(
      'a provider reading at any moment restores a renewing subscription',
      fc.property(
        liveReading,
        fc.integer({ min: 0, max: 90 * DAY }),
        (r, nowMs) => {
          const reread = { ...r, verifiedAtMs: nowMs };
          expect(subscriptionConfirmation(reread, confirmationAt(nowMs))).toBe(
            'confirmed'
          );
          expect(
            subscriptionGrantsEntitlement(reread, confirmationAt(nowMs))
          ).toBe(true);
        }
      )
    );
  });
});

describe('subscriptionConfirmation', () => {
  test('the state changes exactly at the announced moment', () => {
    assertProperty(
      'the state changes exactly at the announced moment',
      fc.property(
        liveReading,
        fc.integer({ min: 0, max: 90 * DAY }),
        (r, nowMs) => {
          const changesAt = subscriptionConfirmationChangesAtMs(
            r,
            confirmationAt(nowMs)
          );
          if (changesAt === null) {
            expect(subscriptionConfirmation(r, confirmationAt(nowMs))).toBe(
              'unverified'
            );
            return;
          }
          expect(
            subscriptionConfirmation(r, confirmationAt(changesAt - 1))
          ).toBe(subscriptionConfirmation(r, confirmationAt(nowMs)));
          expect(
            subscriptionConfirmation(r, confirmationAt(changesAt))
          ).not.toBe(subscriptionConfirmation(r, confirmationAt(nowMs)));
        }
      )
    );
  });

  test('a subscription with no recorded reading is treated as verified now', () => {
    assertProperty(
      'a subscription with no recorded reading is treated as verified now',
      fc.property(
        renewing,
        fc.option(fc.integer({ min: 0, max: 60 * DAY }), { nil: null }),
        fc.integer({ min: 0, max: 90 * DAY }),
        (status, periodEndMs, nowMs) => {
          const legacy = { status, periodEndMs, verifiedAtMs: null };
          expect(subscriptionConfirmation(legacy, confirmationAt(nowMs))).toBe(
            'confirmed'
          );
          expect(
            subscriptionGrantsEntitlement(legacy, confirmationAt(nowMs))
          ).toBe(true);
        }
      )
    );
  });
});
