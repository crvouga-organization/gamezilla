import { describe, expect, mock, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { present as requirePresent } from '@platform/assert-shared/present';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  reachPendingState,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import {
  BillingScreenBody,
  BillingScreenView,
} from '@product/billing-client/billing-screen-view';
import type { BillingView } from '@product/billing-client/billing-view-model';
import {
  buildBillingView,
  CHECKOUT_CONFIRMING_MS,
} from '@product/billing-client/billing-view-model';
import { restoreFromStore } from '@product/billing-client/manage-subscription';
import type { SubscribeOptions } from '@product/billing-client/subscription-actions';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  BENEFITS,
  inputFor,
  MATRIX_CASES,
  matrixCaseName,
  NOW,
  row,
  UNLOCK_LABEL,
} from './billing-matrix';
import { NO_ACTIONS, renderView, STILL_ROUTER } from './billing-screen-fixture';

function present(testId: string): boolean {
  return screen.queryByTestId(testId) !== null;
}

function expectMarkers(view: BillingView, status: HTMLElement): void {
  expect(status.getAttribute('data-period-end')).toBe(
    view.periodEndMs === null ? null : new Date(view.periodEndMs).toISOString()
  );
  const activeKey =
    view.priceKey ??
    (view.primary === 'subscribe' ? SUBSCRIPTION_OFFER.defaultPriceKey : null);
  for (const key of ['subscription_monthly', 'subscription_yearly']) {
    const price = screen.queryByTestId(Handles.billingPrice(key));
    expect(price?.getAttribute('aria-current') ?? null).toBe(
      view.showPricing && activeKey === key ? 'true' : null
    );
  }
}

describe('billing screen: every caller × row × switch × customer', () => {
  for (const matrixCase of MATRIX_CASES) {
    test(matrixCaseName(matrixCase), () => {
      const { caller, kind, enabled, hasCustomer } = matrixCase;
      const view = buildBillingView(
        inputFor(caller, kind, enabled, hasCustomer)
      );
      renderView(view);
      expect(
        screen.getByTestId(Handles.subscriptionEntitlement).textContent
      ).toBe(view.entitlement === 'active' ? OFFER_NAME : 'Free');
      expect(present(Handles.billingSubscribe)).toBe(
        view.primary === 'subscribe'
      );
      expect(present(Handles.billingUnlock)).toBe(view.primary === 'unlock');
      expect(present(Handles.billingManage)).toBe(view.manage);
      expect(present(Handles.billingNotice)).toBe(view.notice !== null);
      expect(present(Handles.billingPricing)).toBe(view.showPricing);
      expect(present(Handles.billingBenefits)).toBe(view.showPricing);
      const status = screen.getByTestId(Handles.billingStatus);
      expect(status.getAttribute('data-state')).toBe(view.state);
      expectMarkers(view, status);
      const credit = screen.queryByTestId(Handles.billingCredit);
      expect(credit !== null).toBe(view.creditCents > 0);
      expect(status.textContent?.length ?? 0).toBeGreaterThan(0);
      cleanup();
    });
  }
});

describe('billing screen: subscription credit', () => {
  test('shows the credit left from the yearly option', () => {
    const view = buildBillingView({
      ...inputFor('account', 'active', true, true),
      row: { ...row('active'), credit_cents: 5300 },
    });
    expect(view.creditCents).toBe(5300);
    renderView(view);
    const credit = screen.getByTestId(Handles.billingCredit);
    expect(credit.getAttribute('data-credit-cents')).toBe('5300');
    expect(credit.textContent).toContain('Subscription credit');
    expect(credit.textContent).toContain('yearly option');
    expect(credit.textContent).toContain('$53.00');
    cleanup();
  });

  test('a debt or a blank balance is not shown as credit', () => {
    for (const credit_cents of [-20, 'nope', null] as const) {
      const view = buildBillingView({
        ...inputFor('account', 'active', true, true),
        row: { ...row('active'), credit_cents },
      });
      expect(view.creditCents).toBe(0);
      renderView(view);
      expect(screen.queryByTestId(Handles.billingCredit)).toBeNull();
      cleanup();
    }
  });
});

describe('billing screen: actions', () => {
  test('buttons call their actions', () => {
    const unlock = mock(() => undefined);
    renderView(buildBillingView(inputFor('guest', 'none', true, false)), {
      ...NO_ACTIONS,
      unlock,
    });
    const button = screen.getByTestId(Handles.billingUnlock);
    expect(button.textContent).toContain(UNLOCK_LABEL);
    fireEvent.click(button);
    expect(unlock).toHaveBeenCalledTimes(1);
    cleanup();

    const subscribe = mock(() => Promise.resolve());
    renderView(buildBillingView(inputFor('account', 'none', true, false)), {
      ...NO_ACTIONS,
      subscribe,
    });
    fireEvent.click(screen.getByTestId(Handles.billingSubscribe));
    expect(subscribe).toHaveBeenCalledTimes(1);
    cleanup();
  });
});

test.each([
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
])(
  'a missed check can retry and only a synced subscription ends the warning at %j',
  async (viewport) => {
    const [subscription, setSubscription] = createSignal(row('incomplete'));
    const first = Promise.withResolvers<boolean>();
    const retry = Promise.withResolvers<boolean>();
    const checkAgain = mock(() => retry.promise).mockImplementationOnce(
      () => first.promise
    );
    const subscribe = mock(async () => undefined);
    const view = () =>
      buildBillingView({
        ...inputFor('account', 'incomplete', true, true),
        row: subscription(),
        checkoutReturnedAtMs: NOW - CHECKOUT_CONFIRMING_MS,
      });
    const harness = renderView(
      view,
      { ...NO_ACTIONS, subscribe, checkAgain },
      viewport
    );
    try {
      const check = screen.getByTestId(Handles.billingCheckAgain);
      fireEvent.click(check);
      fireEvent.click(check);
      reachPendingState(harness.clock);
      flush();
      expect(checkAgain).toHaveBeenCalledTimes(1);
      expect(check).toHaveAttribute('aria-busy', 'true');
      expect(check).toBeDisabled();
      expect(present(Handles.billingSubscribe)).toBe(false);
      first.reject(new Error('Provider unreachable'));
      const failure = await screen.findByTestId(Handles.billingActionFailure);
      expect(failure).toHaveTextContent('Not confirmed yet');
      expect(check).toBeEnabled();
      expect(present(Handles.billingSubscribe)).toBe(false);
      fireEvent.click(check);
      retry.resolve(true);
      await retry.promise;
      flush();
      expect(checkAgain).toHaveBeenCalledTimes(2);
      expect(present(Handles.billingActionFailure)).toBe(false);
      expect(present('toast')).toBe(false);
      expect(view().entitlement).toBe('none');
      expect(view().notice).toBe('unconfirmed');
      expect(present(Handles.billingSubscribe)).toBe(false);
      setSubscription(row('active'));
      flush();
      expect(view().entitlement).toBe('active');
      expect(screen.getByTestId(Handles.billingStatus)).toHaveTextContent(
        /Active/
      );
      expect(present(Handles.billingNotice)).toBe(false);
      expect(present(Handles.billingCheckAgain)).toBe(false);
      expect(present(Handles.billingSubscribe)).toBe(false);
      expect(screen.getByTestId(Handles.billingManage)).toBeEnabled();
      expect(subscribe).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  }
);

describe('billing screen layout', () => {
  test('the whole body scrolls, so a short phone never clips the offer', () => {
    // regression: billing-screen-clips-on-short-phone
    const view = buildBillingView(inputFor('guest', 'none', true, false));
    renderView(view, NO_ACTIONS, { width: 390, height: 640 });
    const shell = requirePresent(
      document.querySelector('[data-screen="billing"]'),
      'billing screen shell'
    );
    expect(
      shell.querySelector('[data-component="ScreenBodyScroll"]')
    ).not.toBeNull();
    expect(screen.getByTestId(Handles.billingScreen)).toBeTruthy();
  });
});

test('renders store-localized display prices when storePrices override catalog prices', () => {
  const harness = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const view = buildBillingView(inputFor('account', 'none', true, false));
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskContext viewport={{ width: 1024, height: 768 }}>
          <BillingScreenBody
            view={view}
            benefits={BENEFITS}
            offer={SUBSCRIPTION_OFFER}
            locale="en-US"
            formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
            actions={NO_ACTIONS}
            storePrices={{
              subscription_monthly: '£5.99',
              subscription_yearly: '£39.99',
            }}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  const monthly = screen.getByTestId(
    Handles.billingPrice('subscription_monthly')
  );
  expect(monthly.textContent).toContain('£5.99');
  const yearly = screen.getByTestId(
    Handles.billingPrice('subscription_yearly')
  );
  expect(yearly.textContent).toContain('£39.99');
  expect(yearly.textContent).toContain('per year');
  expect(yearly.textContent).not.toContain('/month');
  expect(yearly.textContent).not.toContain('$');
  expect(screen.queryByTestId(Handles.billingPriceSaving)).toBeNull();
  expect(screen.getByTestId(Handles.billingSubscribeTerms)).toHaveTextContent(
    'Cancel anytime.'
  );
  expect(screen.queryByText(/from the billing portal/)).toBeNull();
  cleanup();
});

test('selecting yearly option updates terms and passes selected priceKey and currency to subscribe', () => {
  let received: SubscribeOptions | undefined;
  renderView(buildBillingView(inputFor('account', 'none', true, false)), {
    ...NO_ACTIONS,
    subscribe: (_allowDeparture, options) => {
      received = options;
      return Promise.resolve();
    },
  });
  expect(screen.getByTestId(Handles.billingSubscribeTerms).textContent).toBe(
    'Then $7.00 per month. Cancel anytime.'
  );
  expect(screen.getByTestId(Handles.billingPricing).textContent).toContain(
    'Applicable tax is extra.'
  );
  fireEvent.click(
    screen.getByTestId(Handles.billingPrice('subscription_yearly'))
  );
  expect(screen.getByTestId(Handles.billingSubscribeTerms).textContent).toBe(
    'Then $60.00 per year. Cancel anytime.'
  );
  fireEvent.click(screen.getByTestId(Handles.billingSubscribe));
  expect(received).toEqual({
    priceKey: 'subscription_yearly',
    currency: 'usd',
  });
  cleanup();
});

test('resolves regional currency from locale and formats zero-decimal JPY', () => {
  const harness = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  let received: SubscribeOptions | undefined;
  const view = buildBillingView(inputFor('account', 'none', true, false));
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskContext
          viewport={{ width: 1024, height: 768 }}
          destination={STILL_ROUTER}
        >
          <BillingScreenView
            view={view}
            benefits={BENEFITS}
            offer={SUBSCRIPTION_OFFER}
            locale="ja-JP"
            formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
            actions={{
              ...NO_ACTIONS,
              subscribe: (_allowDeparture, options) => {
                received = options;
                return Promise.resolve();
              },
            }}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  expect(
    screen.getByTestId(Handles.billingPrice('subscription_monthly')).textContent
  ).toContain('1,050');
  fireEvent.click(screen.getByTestId(Handles.billingSubscribe));
  expect(received).toEqual({
    priceKey: 'subscription_monthly',
    currency: 'jpy',
  });
  cleanup();
});

test('formats credit using subscription row currency when present', () => {
  const view = buildBillingView({
    ...inputFor('account', 'active', true, true),
    row: { ...row('active'), currency: 'jpy', credit_cents: 1250 },
  });
  expect(view.currency).toBe('jpy');
  renderView(view);
  expect(screen.getByTestId(Handles.billingCredit).textContent).toContain(
    '¥1,250'
  );
  cleanup();
});

test('surfaces retry UI without USD fallback when native storePrices fail to load', () => {
  const harness = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const retry = mock(() => undefined);
  const view = buildBillingView(inputFor('account', 'none', true, false));
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskContext
          viewport={{ width: 1024, height: 768 }}
          destination={STILL_ROUTER}
        >
          <BillingScreenBody
            view={view}
            benefits={BENEFITS}
            offer={SUBSCRIPTION_OFFER}
            locale="en-US"
            formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
            actions={NO_ACTIONS}
            storePricesError
            onRetryStorePrices={retry}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  expect(
    screen.queryByTestId(Handles.billingPrice('subscription_monthly'))
  ).toBeNull();
  expect(screen.getByText(/Store prices couldn't be loaded/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
  cleanup();
});

test('surfaces a clear notice when subscription has an open dispute', () => {
  const view = buildBillingView({
    ...inputFor('account', 'active', true, true),
    row: { ...row('active'), disputed_at: '2026-11-01T00:00:00.000Z' },
  });
  expect(view.disputed).toBe(true);
  renderView(view);
  expect(screen.getByText(/open payment dispute/i)).toBeTruthy();
  cleanup();
});

const restoreButton = { name: 'Restore purchases' };

test('the web and an active subscriber have no restore button', () => {
  renderView(buildBillingView(inputFor('account', 'none', true, false)));
  expect(screen.queryByRole('button', restoreButton)).toBeNull();
  cleanup();
  renderView(buildBillingView(inputFor('account', 'active', true, true)), {
    ...NO_ACTIONS,
    restore: async () => 'restored',
  });
  expect(screen.queryByRole('button', restoreButton)).toBeNull();
  cleanup();
});

test('an empty store suggests checking the account and a later failure replaces that advice', async () => {
  const [online, setOnline] = createSignal(true);
  const restore = mock(async () => 'empty' as const);
  renderView(
    () =>
      buildBillingView({
        ...inputFor('account', 'none', true, false),
        online: online(),
      }),
    { ...NO_ACTIONS, restore }
  );
  fireEvent.click(screen.getByRole('button', restoreButton));
  const notice = await screen.findByTestId('toast');
  expect(notice.getAttribute('data-tone')).toBe('info');
  expect(notice).toHaveTextContent('No purchases found');
  expect(notice).toHaveTextContent('store account');
  expect(screen.queryByText('Purchases restored')).toBeNull();
  expect(screen.getByRole('button', restoreButton)).toBeEnabled();
  restore.mockRejectedValueOnce(new Error('Private store details'));
  fireEvent.click(screen.getByRole('button', restoreButton));
  const retry = await screen.findByTestId('toast-retry');
  const failure = screen.getByTestId('toast');
  expect(failure).toHaveTextContent("Couldn't restore purchases");
  expect(failure).not.toHaveTextContent('Private store details');
  expect(notice).not.toBeInTheDocument();
  setOnline(false);
  flush();
  expect(screen.getByRole('button', restoreButton)).toBeDisabled();
  fireEvent.click(retry);
  expect(restore).toHaveBeenCalledTimes(2);
  cleanup();
});

test.each([false, true])(
  'unconfirmed receipts can be retried even if another purchase activated access (mixed: %s)',
  async (mixed) => {
    const [active, setActive] = createSignal(false);
    const pending = {
      provider: 'google',
      token: 'pending',
      productId: 'monthly',
    } as const;
    const other = { ...pending, token: 'other' };
    let retry = false;
    const finish = mock(async () => {
      setActive(true);
    });
    const confirm = mock(async (token: string) => token === 'other' || retry);
    const restore = mock(async () =>
      mixed && !retry ? [other, pending] : [pending]
    );
    renderView(
      () =>
        buildBillingView(
          inputFor('account', active() ? 'active' : 'none', true, true)
        ),
      {
        ...NO_ACTIONS,
        restore: (whilePersonDecides) =>
          restoreFromStore({
            storeBilling: {
              provider: 'google',
              purchase: async () => null,
              restore,
              finishTransaction: finish,
            },
            confirm,
            whilePersonDecides,
            refresh: () => undefined,
          }),
      }
    );
    fireEvent.click(screen.getByRole('button', restoreButton));
    const failure = await screen.findByTestId('toast');
    expect(failure.getAttribute('data-tone')).toBe('error');
    expect(failure).toHaveTextContent(
      mixed ? 'Some purchases were restored' : "Couldn't restore purchases"
    );
    expect(finish).not.toHaveBeenCalledWith(pending);
    if (mixed) expect(screen.queryByRole('button', restoreButton)).toBeNull();
    retry = true;
    fireEvent.click(screen.getByTestId('toast-retry'));
    const success = await screen.findByText('Purchases restored');
    expect(success.closest('[data-tone]')?.getAttribute('data-tone')).toBe(
      'success'
    );
    expect(restore).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledWith('pending', 'google');
    expect(finish).toHaveBeenCalledWith(pending);
    expect(finish).toHaveBeenCalledTimes(mixed ? 2 : 1);
    expect(screen.queryByTestId('toast-retry')).toBeNull();
    cleanup();
  }
);
