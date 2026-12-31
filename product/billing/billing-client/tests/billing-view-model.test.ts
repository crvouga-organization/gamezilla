import { describe, expect, test } from 'bun:test';
import type {
  BillingNotice,
  BillingPrimaryAction,
  SubscriptionEntitlement,
  SubscriptionState,
} from '@product/billing-client/billing-view-model';
import { buildBillingView } from '@product/billing-client/billing-view-model';
import type { Caller, RowKind } from './billing-matrix';
import {
  DAY,
  inputFor,
  MATRIX_CASES,
  matrixCaseName,
  NOW,
  PAST_END,
  PERIOD_END,
  row,
  SUBSCRIBED_STATES,
  UNLOCK_LABEL,
} from './billing-matrix';

type Expected = {
  readonly entitlement: SubscriptionEntitlement;
  readonly state: SubscriptionState;
  readonly primary: BillingPrimaryAction;
  readonly notice: BillingNotice | null;
};

const ACCOUNT: Record<RowKind, Expected> = {
  none: {
    entitlement: 'none',
    state: 'none',
    primary: 'subscribe',
    notice: null,
  },
  incomplete: {
    entitlement: 'none',
    state: 'incomplete',
    primary: 'subscribe',
    notice: 'incomplete',
  },
  trialing: {
    entitlement: 'active',
    state: 'trialing',
    primary: 'none',
    notice: null,
  },
  active: {
    entitlement: 'active',
    state: 'active',
    primary: 'none',
    notice: null,
  },
  canceling: {
    entitlement: 'active',
    state: 'canceling',
    primary: 'none',
    notice: null,
  },
  delinquent: {
    entitlement: 'active',
    state: 'delinquent',
    primary: 'none',
    notice: 'delinquent',
  },
  ended: {
    entitlement: 'none',
    state: 'ended',
    primary: 'subscribe',
    notice: null,
  },
};

function expected(
  caller: Caller,
  kind: RowKind,
  billingEnabled: boolean
): Expected {
  if (caller === 'guest') {
    return billingEnabled
      ? { entitlement: 'none', state: 'none', primary: 'unlock', notice: null }
      : {
          entitlement: 'none',
          state: 'none',
          primary: 'none',
          notice: 'unavailable',
        };
  }
  const account = ACCOUNT[kind];
  return billingEnabled
    ? account
    : { ...account, primary: 'none', notice: 'unavailable' };
}

describe('billing view: every caller × row × switch × customer', () => {
  for (const matrixCase of MATRIX_CASES) {
    test(matrixCaseName(matrixCase), () => {
      const { caller, kind, enabled, hasCustomer } = matrixCase;
      const view = buildBillingView(
        inputFor(caller, kind, enabled, hasCustomer)
      );
      expect({
        entitlement: view.entitlement,
        state: view.state,
        primary: view.primary,
        notice: view.notice,
      }).toEqual(expected(caller, kind, enabled));
      expect(view.unlockLabel).toBe(
        view.primary === 'unlock' ? UNLOCK_LABEL : null
      );
      expect(view.manage).toBe(enabled && caller === 'account' && hasCustomer);
      expect(view.showPricing).toBe(enabled);
    });
  }
});

describe('billing view: grace', () => {
  test('an ended subscription stays paid through its grace period', () => {
    const input = inputFor('account', 'ended', true, true);
    expect(buildBillingView({ ...input, graceMs: 4 * DAY }).entitlement).toBe(
      'active'
    );
    expect(buildBillingView({ ...input, graceMs: 2 * DAY }).entitlement).toBe(
      'none'
    );
  });

  test('a subscriber the server has not confirmed for longer than grace reads as free', () => {
    for (const kind of SUBSCRIBED_STATES) {
      const input = {
        ...inputFor('account', kind, true, true),
        graceMs: 7 * DAY,
      };
      expect(
        buildBillingView({ ...input, confirmedAtMs: NOW - 7 * DAY }).entitlement
      ).toBe('active');
      expect(
        buildBillingView({ ...input, confirmedAtMs: NOW - 7 * DAY - 1 })
          .entitlement
      ).toBe('none');
    }
  });

  test('offline, a screen offering to subscribe says it needs a connection', () => {
    const input = inputFor('account', 'none', true, true);
    const view = buildBillingView({ ...input, online: false });
    expect(view.primary).toBe('subscribe');
    expect(view.notice).toBe('offline');
    expect(
      buildBillingView({
        ...inputFor('account', 'active', true, true),
        online: false,
      }).notice
    ).toBeNull();
  });

  test('an ended subscription in grace is paid and offered a new checkout', () => {
    const input = inputFor('account', 'ended', true, true);
    const view = buildBillingView({ ...input, graceMs: 4 * DAY });
    expect(view.entitlement).toBe('active');
    expect(view.state).toBe('ended');
    expect(view.primary).toBe('subscribe');
  });

  test('every subscriber row reads as paid', () => {
    for (const kind of SUBSCRIBED_STATES) {
      expect(
        buildBillingView(inputFor('account', kind, true, true)).entitlement
      ).toBe('active');
    }
  });
});

describe('billing view: dates', () => {
  test('a trial counts whole days down to its end', () => {
    const view = buildBillingView(inputFor('account', 'trialing', true, true));
    expect(view.periodEndMs).toBe(Date.parse(PERIOD_END));
    expect(view.daysLeft).toBe(10);
  });

  test('an end in the past has no days left', () => {
    const view = buildBillingView(inputFor('account', 'ended', true, true));
    expect(view.periodEndMs).toBe(Date.parse(PAST_END));
    expect(view.daysLeft).toBeNull();
  });

  test('an incomplete checkout has no date', () => {
    const view = buildBillingView(
      inputFor('account', 'incomplete', true, true)
    );
    expect(view.periodEndMs).toBeNull();
    expect(view.priceKey).toBe('subscription_monthly');
  });

  test('subscription credit is the balance in cents, never below nothing', () => {
    const base = inputFor('account', 'active', true, true);
    expect(
      buildBillingView({
        ...base,
        row: { ...row('active'), credit_cents: 5300 },
      }).creditCents
    ).toBe(5300);
    expect(
      buildBillingView({
        ...base,
        row: { ...row('active'), credit_cents: '4600' },
      }).creditCents
    ).toBe(4600);
    expect(
      buildBillingView({ ...base, row: { ...row('active'), credit_cents: -5 } })
        .creditCents
    ).toBe(0);
    expect(
      buildBillingView(inputFor('guest', 'active', true, true)).creditCents
    ).toBe(0);
  });

  test('a trialing row set to cancel reads as canceling', () => {
    const view = buildBillingView({
      ...inputFor('account', 'trialing', true, true),
      row: row('trialing', true),
    });
    expect(view.state).toBe('canceling');
  });
});
