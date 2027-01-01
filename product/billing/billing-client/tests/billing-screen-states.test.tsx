import { describe, expect, mock, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { BillingRequestError } from '@product/billing-client/billing-request-error';
import { BillingScreenView } from '@product/billing-client/billing-screen-view';
import type { BillingViewInput } from '@product/billing-client/billing-view-model';
import {
  billingViewChangesAtMs,
  buildBillingView,
  CHECKOUT_CONFIRMING_MS,
} from '@product/billing-client/billing-view-model';
import { OfferWelcomeModal } from '@product/billing-client/offer-welcome-modal';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  BENEFITS,
  DAY,
  inputFor,
  NOW,
  PERIOD_END,
  row,
} from './billing-matrix';
import { NO_ACTIONS, renderView } from './billing-screen-fixture';

const GRACE_MS = 7 * DAY;

function account(patch: Partial<BillingViewInput>): BillingViewInput {
  return { ...inputFor('account', 'none', true, true), ...patch };
}

function statusText(): string {
  return screen.getByTestId(Handles.billingStatus).textContent ?? '';
}

const PHONE = { width: 390, height: 844 };

test('a sales pause withdraws the offer from an open page and keeps restoration available', () => {
  const [canSubscribe, setCanSubscribe] = createSignal(true);
  const restore = mock(async () => 'empty' as const);
  renderView(
    () => buildBillingView(account({ canSubscribe: canSubscribe() })),
    { ...NO_ACTIONS, restore },
    PHONE
  );
  try {
    expect(screen.getByTestId(Handles.billingSubscribe)).toBeEnabled();
    setCanSubscribe(false);
    flush();
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
    expect(screen.queryByTestId(Handles.billingSubscribeTerms)).toBeNull();
    expect(screen.queryByTestId(Handles.billingPricing)).toBeNull();
    expect(screen.queryByTestId(Handles.billingBenefits)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restore purchases' }));
    expect(restore).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();
  }
});

test('the offline warning stays with the disabled checkout on a phone', () => {
  renderView(buildBillingView(account({ online: false })), NO_ACTIONS, PHONE);
  const notice = screen.getByTestId(Handles.billingNotice);
  const subscribe = screen.getByTestId(Handles.billingSubscribe);
  expect(subscribe).toBeDisabled();
  expect(notice.getAttribute('data-tone')).toBe('warning');
  expect(subscribe.closest('[data-component="Card"]')?.contains(notice)).toBe(
    true
  );
  cleanup();
});

describe('billing screen: before the subscription is known', () => {
  // regression: billing-inactive-entitlement-flash-before-subscription-loads
  test('a subscriber whose row has not loaded is never shown the subscription offer or a checkout', () => {
    const view = buildBillingView(account({ row: null, loading: true }));
    expect(view.state).toBe('loading');
    expect(view.primary).toBe('none');
    expect(view.manage).toBe(false);
    renderView(view);
    expect(screen.queryByText('No subscription')).toBeNull();
    expect(screen.queryByTestId(Handles.subscriptionEntitlement)).toBeNull();
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
    expect(statusText()).not.toContain('No subscription yet.');
    expect(statusText()).toContain('Checking your subscription');
    cleanup();
  });

  test('a row on the device is shown at once, loading or not', () => {
    const view = buildBillingView(
      account({ row: row('active'), loading: true })
    );
    expect(view.state).toBe('active');
    expect(view.entitlement).toBe('active');
  });

  test('loading says nothing to someone who may not manage billing', () => {
    const view = buildBillingView({
      ...inputFor('guest', 'none', true, false),
      loading: true,
    });
    expect(view.state).toBe('none');
    expect(view.primary).toBe('unlock');
  });
});

function expectCheckWithoutCheckout(): void {
  const check = screen.getByTestId(Handles.billingCheckAgain);
  const card = check.closest('[data-component="Card"]');
  expect(check).toBeEnabled();
  expect(card?.contains(screen.getByTestId(Handles.billingNotice))).toBe(true);
  expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
  expect(screen.queryByTestId(Handles.billingSubscribeTerms)).toBeNull();
  expect(screen.queryByTestId(Handles.billingPricing)).toBeNull();
}

test.each(['opening', 'failed'])(
  'a paid return removes the previous checkout handoff and retry while %s',
  async (stage) => {
    const [returnedAt, setReturnedAt] = createSignal<number | null>(null);
    const opening = Promise.withResolvers<void>();
    const subscribe = mock(() => opening.promise);
    renderView(
      () => buildBillingView(account({ checkoutReturnedAtMs: returnedAt() })),
      { ...NO_ACTIONS, subscribe },
      PHONE
    );
    try {
      fireEvent.click(screen.getByTestId(Handles.billingSubscribe));
      await screen.findByRole('dialog');
      if (stage === 'failed') {
        opening.reject(new BillingRequestError('expired', 'expired'));
        await screen.findByTestId('toast-retry');
      }
      setReturnedAt(NOW - CHECKOUT_CONFIRMING_MS);
      flush();
      expectCheckWithoutCheckout();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByTestId('toast-retry')).toBeNull();
      expect(screen.queryByText(/Nothing was charged/)).toBeNull();
      expect(subscribe).toHaveBeenCalledTimes(1);
    } finally {
      opening.resolve();
      cleanup();
    }
  }
);

test('an offline checkout return keeps the warning and restores verification on reconnect', async () => {
  const [online, setOnline] = createSignal(false);
  const [returnedAt, setReturnedAt] = createSignal(NOW);
  const checkAgain = mock(async () => false);
  const restore = mock(async () => 'empty' as const);
  const view = () =>
    buildBillingView(
      account({ online: online(), checkoutReturnedAtMs: returnedAt() })
    );
  renderView(view, { ...NO_ACTIONS, checkAgain, restore }, PHONE);
  try {
    expect(view().notice).toBe('confirming');
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
    expect(screen.queryByTestId(Handles.billingCheckAgain)).toBeNull();
    setReturnedAt(NOW - CHECKOUT_CONFIRMING_MS);
    flush();
    expect(view().notice).toBe('unconfirmed');
    expect(view().checkAgain).toBe(false);
    expect(view().askProvider).toBe(false);
    expect(statusText()).toBe('Payment not confirmed yet');
    const notice = screen.getByTestId(Handles.billingNotice);
    expect(notice.getAttribute('data-tone')).toBe('warning');
    expect(notice).toHaveTextContent('may have gone through');
    expect(notice).toHaveTextContent('Reconnect to check before paying again');
    expect(screen.queryByTestId(Handles.billingCheckAgain)).toBeNull();
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Restore purchases' })
    ).toBeDisabled();
    expect(checkAgain).not.toHaveBeenCalled();
    setOnline(true);
    flush();
    expect(view().askProvider).toBe(true);
    expectCheckWithoutCheckout();
    screen.getByTestId(Handles.billingCheckAgain).click();
    await screen.findByTestId(Handles.billingActionFailure);
    expect(checkAgain).toHaveBeenCalledTimes(1);
    expect(view().notice).toBe('unconfirmed');
    fireEvent.click(screen.getByRole('button', { name: 'Restore purchases' }));
    expect(restore).toHaveBeenCalledTimes(1);
    expectCheckWithoutCheckout();
  } finally {
    cleanup();
  }
});

describe('billing screen: back from paying at checkout', () => {
  test('before the subscription shows, the payment is being confirmed and no second checkout is offered', () => {
    const view = buildBillingView(account({ checkoutReturnedAtMs: NOW }));
    expect(view.state).toBe('none');
    expect(view.notice).toBe('confirming');
    expect(view.primary).toBe('none');
    expect(view.checkAgain).toBe(false);
    renderView(view);
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
    expect(
      screen.getByTestId(Handles.billingNotice).getAttribute('data-notice')
    ).toBe('confirming');
    expect(screen.getByTestId(Handles.billingNotice).textContent).toContain(
      'Confirming your payment'
    );
    cleanup();
  });

  test('after the wait it may have gone through: check again before paying again', () => {
    const returnedAt = NOW - CHECKOUT_CONFIRMING_MS;
    const view = buildBillingView(
      account({ checkoutReturnedAtMs: returnedAt })
    );
    expect(view.notice).toBe('unconfirmed');
    expect(view.checkAgain).toBe(true);
    expect(view.primary).toBe('none');
    renderView(view, NO_ACTIONS, PHONE);
    expect(screen.getByTestId(Handles.billingNotice).textContent).toContain(
      'Check again before paying again'
    );
    expectCheckWithoutCheckout();
    cleanup();
  });

  test('the screen looks again the moment the wait is over', () => {
    expect(billingViewChangesAtMs(account({ checkoutReturnedAtMs: NOW }))).toBe(
      NOW + CHECKOUT_CONFIRMING_MS
    );
  });

  test('a new subscription ends the wait', () => {
    const view = buildBillingView(
      account({ checkoutReturnedAtMs: NOW, row: row('trialing') })
    );
    expect(view.notice).toBeNull();
    expect(view.state).toBe('trialing');
  });

  test('an ended subscriber subscribing again waits for the new subscription too', () => {
    const view = buildBillingView({
      ...inputFor('account', 'ended', true, true),
      checkoutReturnedAtMs: NOW,
    });
    expect(view.notice).toBe('confirming');
    expect(view.primary).toBe('none');
  });
});

describe('billing screen: subscription welcome', () => {
  test('a new subscription welcomes the person once, then stays dismissed', () => {
    let open = true;
    const harness = createHarnessClock();
    const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
    const view = buildBillingView(account({ row: row('trialing') }));
    render(() => (
      <I18nProvider i18n={i18n}>
        <ClockProvider clock={harness.clock} timers={harness.timers}>
          <TaskContext viewport={{ width: 1024, height: 768 }}>
            <BillingScreenView
              view={view}
              benefits={BENEFITS}
              offer={SUBSCRIPTION_OFFER}
              locale="en-US"
              formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
              actions={NO_ACTIONS}
              welcome={
                <OfferWelcomeModal
                  benefits={BENEFITS}
                  open={open}
                  onClose={() => {
                    open = false;
                  }}
                />
              }
            />
          </TaskContext>
        </ClockProvider>
      </I18nProvider>
    ));
    expect(
      screen.getByTestId(Handles.billingOfferWelcome).textContent
    ).toContain(`Welcome, ${OFFER_NAME}!`);
    fireEvent.click(screen.getByTestId(Handles.billingOfferWelcomeContinue));
    expect(open).toBe(false);
    cleanup();
  });
});

test.each([
  ['trialing', false, 'Free trial · end date unavailable'],
  ['active', false, 'Active · renewal date unavailable'],
  ['active', true, 'Canceled · end date unavailable'],
] as const)(
  'missing subscription date for %s, canceling=%s',
  (status, cancel, words) => {
    renderView(
      buildBillingView(
        account({
          row: { ...row(status, cancel), current_period_end: null },
        })
      )
    );
    const shown = statusText();
    cleanup();
    expect(shown).toBe(words);
  }
);

describe('billing screen: the free trial', () => {
  // regression: billing-trial-days-left-plural
  test('a trial with one day left says "1 day left"', () => {
    const endsTomorrow = new Date(NOW + DAY).toISOString();
    const view = buildBillingView(
      account({ row: row('trialing', false, endsTomorrow) })
    );
    expect(view.daysLeft).toBe(1);
    renderView(view);
    expect(statusText()).toContain('(1 day left)');
    expect(statusText()).not.toContain('days left');
    cleanup();
  });

  test('a trial with several days left counts them in the plural', () => {
    renderView(buildBillingView(account({ row: row('trialing') })));
    expect(statusText()).toContain('(10 days left)');
    cleanup();
  });
});

describe('billing screen: the last day of the subscription entitlement', () => {
  const entitlementEnd = Date.parse(PERIOD_END) + GRACE_MS;
  const entitlementDay = new Date(entitlementEnd).toISOString().slice(0, 10);

  test('a canceled subscription keeps the subscription entitlement through grace, and says so', () => {
    const view = buildBillingView(
      account({ row: row('active', true), graceMs: GRACE_MS })
    );
    expect(view.entitlementEndsMs).toBe(entitlementEnd);
    renderView(view);
    expect(statusText()).toContain(
      `Subscription entitlement until ${entitlementDay}`
    );
    expect(
      screen
        .getByTestId(Handles.billingStatus)
        .getAttribute('data-entitlement-end')
    ).toBe(new Date(entitlementEnd).toISOString());
    cleanup();
  });

  test('a failed payment keeps the subscription entitlement through grace, and says so', () => {
    const view = buildBillingView(
      account({ row: row('delinquent'), graceMs: GRACE_MS })
    );
    renderView(view);
    expect(statusText()).toContain(
      `Payment failed · Subscription entitlement until ${entitlementDay}`
    );
    cleanup();
  });

  test('an ended subscription inside grace says when its subscription entitlement stops', () => {
    const endedYesterday = new Date(NOW - DAY).toISOString();
    const view = buildBillingView(
      account({ row: row('ended', false, endedYesterday), graceMs: GRACE_MS })
    );
    expect(view.entitlement).toBe('active');
    renderView(view);
    const day = new Date(NOW - DAY + GRACE_MS).toISOString().slice(0, 10);
    expect(statusText()).toContain(`Subscription entitlement until ${day}`);
    cleanup();
  });
});

describe('billing screen: no entitlement end date', () => {
  test('past grace, or renewing, no last day is told', () => {
    const longAgo = new Date(NOW - 30 * DAY).toISOString();
    for (const subscription of [row('ended', false, longAgo), row('active')]) {
      const view = buildBillingView(
        account({ row: subscription, graceMs: GRACE_MS })
      );
      expect(view.entitlementEndsMs).toBeNull();
      renderView(view);
      expect(statusText()).not.toContain('entitlement until');
      cleanup();
    }
  });

  test('a refunded subscription with no period end says only that it ended', () => {
    const view = buildBillingView(
      account({
        row: { ...row('ended', false), current_period_end: null },
      })
    );
    renderView(view);
    expect(statusText()).toBe('Subscription ended');
    cleanup();
  });
});

describe('billing screen: why opening checkout failed', () => {
  async function failedWith(error: Error): Promise<HTMLElement> {
    renderView(buildBillingView(account({})), {
      ...NO_ACTIONS,
      subscribe: () => Promise.reject(error),
    });
    fireEvent.click(screen.getByTestId(Handles.billingSubscribe));
    return await screen.findByTestId('toast');
  }

  test('an unreachable payment provider says nothing was charged and to try again', async () => {
    const failure = await failedWith(
      new BillingRequestError(
        'provider_unavailable',
        'billing checkout failed (503)'
      )
    );
    expect(failure.getAttribute('data-tone')).toBe('error');
    expect(failure.textContent).toContain("Couldn't open checkout");
    expect(failure.textContent).toContain('Nothing was charged');
    expect(screen.getByTestId('toast-retry')).toBeDefined();
    cleanup();
  });

  test('an expired payment page offers a fresh one instead of a stale link', async () => {
    const failure = await failedWith(
      new BillingRequestError('expired', 'billing startCheckout expired')
    );
    expect(failure.textContent).toContain('Nothing was charged');
    expect(failure.textContent).toContain('Try again in a moment');
    expect(screen.getByTestId('toast-retry')).toBeDefined();
    cleanup();
  });

  test('an account that already has a subscription is told so', async () => {
    const failure = await failedWith(
      new BillingRequestError(
        'has_subscription',
        'billing checkout failed (409)'
      )
    );
    expect(failure.textContent).toContain('already have a subscription');
    expect(
      screen.getByTestId(Handles.billingSubscribe).textContent
    ).not.toContain('already have a subscription');
    cleanup();
  });
});

describe('billing screen: an unexpected checkout failure', () => {
  // regression: billing-checkout-failure-no-recovery
  test('an unexpected failure closes the handoff and offers to try again', async () => {
    let attempts = 0;
    renderView(buildBillingView(account({})), {
      ...NO_ACTIONS,
      subscribe: () => {
        attempts += 1;
        return Promise.reject(new Error('boom'));
      },
    });
    fireEvent.click(screen.getByTestId(Handles.billingSubscribe));
    const failure = await screen.findByTestId('toast');
    expect(failure.textContent).toContain("Couldn't open checkout");
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('toast-retry'));
    await waitFor(() => expect(attempts).toBe(2));
    cleanup();
  });
});

describe('billing handoff isolation', () => {
  // regression: billing-checkout-failure-no-recovery
  test('a pending checkout owns focus and cannot be dismissed with Escape', async () => {
    const pending = Promise.withResolvers<void>();
    renderView(buildBillingView(account({})), {
      ...NO_ACTIONS,
      subscribe: () => pending.promise,
    });
    fireEvent.click(screen.getByTestId(Handles.billingSubscribe));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBe(dialog);
    pending.reject(new Error('connection lost'));
    await screen.findByTestId('toast-retry');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    cleanup();
  });

  // regression: billing-checkout-failure-no-recovery
  test.each([false, true])(
    'a portal failure offers a retry without deciding a charge, pending=%s',
    async (pending) => {
      const input = pending
        ? account({ checkoutReturnedAtMs: NOW - CHECKOUT_CONFIRMING_MS })
        : account({ row: row('active') });
      const error = pending
        ? new BillingRequestError('provider_unavailable', 'portal down')
        : new Error('connection lost');
      const manage = mock(() => Promise.reject(error));
      renderView(buildBillingView(input), { ...NO_ACTIONS, manage });
      try {
        fireEvent.click(screen.getByTestId(Handles.billingManage));
        const failure = await screen.findByTestId('toast');
        expect(failure.textContent).toContain("Couldn't open billing");
        expect(failure.textContent).not.toContain('Nothing was charged');
        if (pending) expectCheckWithoutCheckout();
        fireEvent.click(screen.getByTestId('toast-retry'));
        await waitFor(() => expect(manage).toHaveBeenCalledTimes(2));
      } finally {
        cleanup();
      }
    }
  );
});
