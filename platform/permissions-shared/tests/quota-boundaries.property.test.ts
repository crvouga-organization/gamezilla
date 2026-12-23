import { describe, expect, test } from 'bun:test';
import { decideQuota } from '@platform/permissions-shared/decision';
import { checkLimit } from '@platform/permissions-shared/evaluate';
import { definePolicy } from '@platform/permissions-shared/policy';
import type {
  QuotaGrant,
  QuotaWindow,
} from '@platform/permissions-shared/quota-window';
import { quotaWindowBounds } from '@platform/permissions-shared/quota-window';
import { createSubject } from '@platform/permissions-shared/subject';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const NY = 'America/New_York';
const BERLIN = 'Europe/Berlin';

const LOCAL_DAY: QuotaGrant = {
  limit: 5,
  window: 'day',
  resetBoundary: 'userLocalMidnight',
};

const UTC_DAY: QuotaGrant = {
  limit: 5,
  window: 'day',
  resetBoundary: 'utcMidnight',
};

const UTC_WEEK: QuotaGrant = {
  limit: 5,
  window: 'week',
  resetBoundary: 'utcMidnight',
};

const UTC_MONTH: QuotaGrant = {
  limit: 5,
  window: 'month',
  resetBoundary: 'utcMidnight',
};

function quotaPolicy(limit: number | null, window: QuotaWindow = 'day') {
  return definePolicy({
    roles: {
      player: {
        grants: [],
        permissions: [],
        limits: { 'rooms:active': limit },
        quotas: {
          'match:ranked': { limit, window, resetBoundary: 'utcMidnight' },
        },
      },
    },
  });
}

function assertTransition(
  grant: QuotaGrant,
  boundaryMs: number,
  timeZone?: string
): void {
  const before = quotaWindowBounds({
    grant,
    nowMs: boundaryMs - 1,
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  const at = quotaWindowBounds({
    grant,
    nowMs: boundaryMs,
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  const after = quotaWindowBounds({
    grant,
    nowMs: boundaryMs + 1,
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  expect(before.resetsAtMs).toBe(boundaryMs);
  expect(at.startMs).toBe(boundaryMs);
  expect(after.startMs).toBe(boundaryMs);
  expect(at.resetsAtMs).toBe(after.resetsAtMs);
}

type DstDaySpec = {
  readonly timeZone: string;
  readonly noonIso: string;
  readonly startIso: string;
  readonly resetIso: string;
  readonly expectedHours: number;
};

function assertDstDay(spec: DstDaySpec): void {
  const bounds = quotaWindowBounds({
    grant: LOCAL_DAY,
    nowMs: Date.parse(spec.noonIso),
    timeZone: spec.timeZone,
  });
  expect(bounds.startMs).toBe(Date.parse(spec.startIso));
  expect(bounds.resetsAtMs).toBe(Date.parse(spec.resetIso));
  expect((bounds.resetsAtMs ?? 0) - bounds.startMs).toBe(
    spec.expectedHours * HOUR_MS
  );
  assertTransition(LOCAL_DAY, Date.parse(spec.resetIso), spec.timeZone);
}

describe('quota window boundaries: UTC and DST', () => {
  test('UTC midnight transitions for day, week, and month', () => {
    assertTransition(UTC_DAY, Date.parse('2026-06-15T00:00:00.000Z'));
    assertTransition(UTC_WEEK, Date.parse('2026-06-15T00:00:00.000Z'));
    assertTransition(UTC_MONTH, Date.parse('2026-07-01T00:00:00.000Z'));
  });

  test('DST spring-forward and fall-back in America/New_York and Europe/Berlin', () => {
    assertDstDay({
      timeZone: NY,
      noonIso: '2026-03-08T12:00:00Z',
      startIso: '2026-03-08T05:00:00Z',
      resetIso: '2026-03-09T04:00:00Z',
      expectedHours: 23,
    });
    assertDstDay({
      timeZone: NY,
      noonIso: '2026-11-01T12:00:00Z',
      startIso: '2026-11-01T04:00:00Z',
      resetIso: '2026-11-02T05:00:00Z',
      expectedHours: 25,
    });
    assertDstDay({
      timeZone: BERLIN,
      noonIso: '2026-03-29T12:00:00Z',
      startIso: '2026-03-28T23:00:00Z',
      resetIso: '2026-03-29T22:00:00Z',
      expectedHours: 23,
    });
    assertDstDay({
      timeZone: BERLIN,
      noonIso: '2026-10-25T12:00:00Z',
      startIso: '2026-10-24T22:00:00Z',
      resetIso: '2026-10-25T23:00:00Z',
      expectedHours: 25,
    });
  });
});

describe('quota window boundaries: month-end and leap year', () => {
  test('month-end transitions from 2026-01-31 through 2026-02-28 to 2026-03-01', () => {
    expect(
      quotaWindowBounds({
        grant: UTC_MONTH,
        nowMs: Date.parse('2026-01-31T23:59:59.999Z'),
      })
    ).toEqual({
      startMs: Date.parse('2026-01-01T00:00:00.000Z'),
      resetsAtMs: Date.parse('2026-02-01T00:00:00.000Z'),
    });
    expect(
      quotaWindowBounds({
        grant: UTC_MONTH,
        nowMs: Date.parse('2026-02-28T23:59:59.999Z'),
      })
    ).toEqual({
      startMs: Date.parse('2026-02-01T00:00:00.000Z'),
      resetsAtMs: Date.parse('2026-03-01T00:00:00.000Z'),
    });
    assertTransition(UTC_DAY, Date.parse('2026-03-01T00:00:00.000Z'));
    assertTransition(UTC_MONTH, Date.parse('2026-03-01T00:00:00.000Z'));
  });

  test('leap year 2028-02-29 day and month windows', () => {
    expect(
      quotaWindowBounds({
        grant: UTC_DAY,
        nowMs: Date.parse('2028-02-29T12:00:00.000Z'),
      })
    ).toEqual({
      startMs: Date.parse('2028-02-29T00:00:00.000Z'),
      resetsAtMs: Date.parse('2028-03-01T00:00:00.000Z'),
    });
    expect(
      quotaWindowBounds({
        grant: UTC_MONTH,
        nowMs: Date.parse('2028-02-29T23:59:59.999Z'),
      })
    ).toEqual({
      startMs: Date.parse('2028-02-01T00:00:00.000Z'),
      resetsAtMs: Date.parse('2028-03-01T00:00:00.000Z'),
    });
    assertTransition(UTC_DAY, Date.parse('2028-02-29T00:00:00.000Z'));
    assertTransition(UTC_DAY, Date.parse('2028-03-01T00:00:00.000Z'));
    assertTransition(UTC_MONTH, Date.parse('2028-03-01T00:00:00.000Z'));
  });
});

describe('quota window boundaries: rolling24h and lifetime', () => {
  test('property: rolling24h and lifetime are invariant across dates and time zones', () => {
    assertProperty(
      'rolling24h and lifetime invariants',
      fc.property(
        fc.integer({
          min: Date.parse('2026-01-01T00:00:00Z'),
          max: Date.parse('2029-01-01T00:00:00Z'),
        }),
        fc.constantFrom('UTC', NY, BERLIN),
        (nowMs, timeZone) => {
          const rolling = quotaWindowBounds({
            grant: {
              limit: 5,
              window: 'rolling24h',
              resetBoundary: 'userLocalMidnight',
            },
            nowMs,
            timeZone,
          });
          expect(rolling).toEqual({
            startMs: nowMs - DAY_MS,
            resetsAtMs: nowMs + DAY_MS,
          });
          const lifetime = quotaWindowBounds({
            grant: {
              limit: 5,
              window: 'lifetime',
              resetBoundary: 'userLocalMidnight',
            },
            nowMs,
            timeZone,
          });
          expect(lifetime).toEqual({ startMs: 0, resetsAtMs: null });
        }
      ),
      { seed: 20_261_401, numRuns: 300 }
    );
  });
});

describe('quota window boundaries: contiguity across DST and leap years', () => {
  test('property: calendar windows are contiguous across 2026-2028 DST and leap-year boundaries', () => {
    assertProperty(
      'calendar window contiguity',
      fc.property(
        fc.integer({
          min: Date.parse('2026-01-01T00:00:00Z'),
          max: Date.parse('2028-12-31T23:59:59Z'),
        }),
        fc.constantFrom('UTC', NY, BERLIN),
        fc.constantFrom('day' as const, 'week' as const, 'month' as const),
        (nowMs, timeZone, window) => {
          const grant: QuotaGrant = {
            limit: 3,
            window,
            resetBoundary: 'userLocalMidnight',
          };
          const current = quotaWindowBounds({ grant, nowMs, timeZone });
          const resetsAtMs = current.resetsAtMs ?? 0;
          expect(current.startMs).toBeLessThanOrEqual(nowMs);
          expect(nowMs).toBeLessThan(resetsAtMs);
          expect(
            quotaWindowBounds({ grant, nowMs: resetsAtMs - 1, timeZone })
          ).toEqual(current);
          const next = quotaWindowBounds({
            grant,
            nowMs: resetsAtMs,
            timeZone,
          });
          expect(next.startMs).toBe(resetsAtMs);
          expect(next.resetsAtMs ?? 0).toBeGreaterThan(resetsAtMs);
        }
      ),
      { seed: 20_261_402, numRuns: 400 }
    );
  });
});

function assertFiniteBoundaries(limit: number, nowMs: number): void {
  const subject = createSubject(['player']);
  const policy = quotaPolicy(limit);

  const atZero = decideQuota(policy, subject, 'match:ranked', {
    used: 0,
    nowMs,
  });
  expect(atZero.allowed).toBe(true);
  expect(atZero.remaining).toBe(limit - 1);
  expect(atZero.limit).toBe(limit);

  const atLast = decideQuota(policy, subject, 'match:ranked', {
    used: limit - 1,
    nowMs,
  });
  expect(atLast.allowed).toBe(true);
  expect(atLast.remaining).toBe(0);

  for (const used of [limit, limit + 1]) {
    const denied = decideQuota(policy, subject, 'match:ranked', {
      used,
      nowMs,
    });
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toBe('quota_exhausted');
    expect(denied.remaining).toBe(0);
    expect(denied.limit).toBe(limit);
  }

  expect(checkLimit(policy, subject, 'rooms:active', limit - 1)).toEqual({
    allowed: true,
    limit,
    remaining: 1,
  });
  expect(checkLimit(policy, subject, 'rooms:active', limit)).toEqual({
    allowed: false,
    limit,
    remaining: 0,
  });
}

describe('exact quota boundaries: finite and zero', () => {
  const subject = createSubject(['player']);
  const nowMs = Date.parse('2026-06-15T12:00:00Z');

  test('property: exact boundaries at 0, limit-1, limit, and limit+1', () => {
    assertProperty(
      'exact quota boundaries',
      fc.property(fc.integer({ min: 1, max: 1_000 }), (limit) => {
        assertFiniteBoundaries(limit, nowMs);
      }),
      { seed: 20_261_403, numRuns: 300 }
    );
  });

  test('zero limit denies positive consumption and allows zero-cost probes', () => {
    const policy = quotaPolicy(0);
    const denied = decideQuota(policy, subject, 'match:ranked', {
      used: 0,
      nowMs,
    });
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toBe('quota_exhausted');
    expect(denied.limit).toBe(0);
    expect(denied.remaining).toBe(0);

    const zeroAmount = decideQuota(policy, subject, 'match:ranked', {
      used: 0,
      amount: 0,
      nowMs,
    });
    expect(zeroAmount.allowed).toBe(true);
    expect(zeroAmount.remaining).toBe(0);
    expect(checkLimit(policy, subject, 'rooms:active', 0)).toEqual({
      allowed: false,
      limit: 0,
      remaining: 0,
    });
  });
});

describe('exact quota boundaries: unlimited', () => {
  const subject = createSubject(['player']);
  const nowMs = Date.parse('2026-06-15T12:00:00Z');

  test('property: unlimited (null) quota always allows any valid usage', () => {
    const policy = quotaPolicy(null);
    assertProperty(
      'unlimited quota always allows',
      fc.property(
        fc.nat({ max: 1_000_000 }),
        fc.nat({ max: 1_000 }),
        (used, amount) => {
          const decision = decideQuota(policy, subject, 'match:ranked', {
            used,
            amount,
            nowMs,
          });
          expect(decision.allowed).toBe(true);
          expect(decision.limit).toBeUndefined();
          expect(decision.remaining).toBeUndefined();
          expect(checkLimit(policy, subject, 'rooms:active', used)).toEqual({
            allowed: true,
            limit: null,
            remaining: null,
          });
        }
      ),
      { seed: 20_261_404, numRuns: 200 }
    );
  });
});
