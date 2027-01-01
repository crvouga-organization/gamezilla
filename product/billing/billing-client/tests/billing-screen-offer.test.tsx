import { afterEach, describe, expect, mock, test } from 'bun:test';
import { type I18n, setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type {
  StoreBillingPort,
  StoreProductOffer,
} from '@platform/payments-shared/offer';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  BillingScreenBody,
  BillingScreenView,
} from '@product/billing-client/billing-screen-view';
import type {
  BillingView,
  BillingViewInput,
} from '@product/billing-client/billing-view-model';
import {
  buildBillingView,
  CHECKOUT_CONFIRMING_MS,
} from '@product/billing-client/billing-view-model';
import { CancellationFeedbackForm } from '@product/billing-client/cancellation-feedback-form';
import type { BillingActions } from '@product/billing-client/subscription-actions';
import { useNativeStorePrices } from '@product/billing-client/use-native-store-prices';
import { CANCELLATION_COMMENT_LIMIT } from '@product/billing-shared/cancellation-feedback';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { BENEFITS, DAY, inputFor, NOW, PAST_END, row } from './billing-matrix';

const NO_ACTIONS: BillingActions = {
  subscribe: () => Promise.resolve(),
  manage: () => Promise.resolve(),
  unlock: () => undefined,
  checkAgain: () => undefined,
};

const STILL_ROUTER: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

type Rendering = {
  readonly whole?: boolean;
  readonly width?: number;
  readonly actions?: BillingActions;
  readonly feedback?: () => JSX.Element;
  readonly benefits?: typeof BENEFITS;
  readonly i18n?: I18n;
  readonly storePrices?: Readonly<Record<string, string>> | undefined;
  readonly store?: Pick<StoreBillingPort, 'loadProducts'>;
};

function renderView(view: BillingView, rendering: Rendering = {}) {
  const harness = createHarnessClock();
  const i18n =
    rendering.i18n ?? setupI18n({ locale: 'en', messages: { en: {} } });
  const Screen =
    rendering.whole === false ? BillingScreenBody : BillingScreenView;
  return render(() => {
    const native = useNativeStorePrices(rendering.store);
    return (
      <I18nProvider i18n={i18n}>
        <ClockProvider clock={harness.clock} timers={harness.timers}>
          <TaskContext
            viewport={{ width: rendering.width ?? 390, height: 844 }}
            destination={STILL_ROUTER}
          >
            <Screen
              view={view}
              benefits={rendering.benefits ?? BENEFITS}
              offer={SUBSCRIPTION_OFFER}
              locale="en-US"
              formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
              actions={rendering.actions ?? NO_ACTIONS}
              cancellationFeedback={rendering.feedback?.()}
              storePrices={rendering.storePrices ?? native.prices()}
              storePricesLoading={native.loading()}
              storePricesError={native.error()}
              onRetryStorePrices={native.retry}
            />
          </TaskContext>
        </ClockProvider>
      </I18nProvider>
    );
  });
}

function account(patch: Partial<BillingViewInput>): BillingViewInput {
  return { ...inputFor('account', 'none', true, true), ...patch };
}

function textOf(testId: string): string {
  return screen.getByTestId(testId).textContent ?? '';
}

function priceRow(key: string): HTMLElement {
  return screen.getByTestId(Handles.billingPrice(key));
}

const PREVIEW = { name: 'Preview dinosaur' };

function openPreview() {
  expect(screen.queryByTestId('pet-preview')).toBeNull();
  const trigger = screen.getByRole('button', PREVIEW);
  expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  trigger.focus();
  fireEvent.click(trigger);
  flush();
  const dialog = screen.getByRole('dialog', { name: 'Dinosaur preview' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(dialog.contains(document.activeElement)).toBe(true);
  return { trigger, preview: within(dialog) };
}

function trySpecies(species: string) {
  const { trigger, preview } = openPreview();
  fireEvent.click(preview.getByTestId('pet-part-species'));
  flush();
  fireEvent.click(preview.getByTestId(`pet-species-${species}`));
  flush();
  expect(preview.getByTestId('pet-preview')).toHaveAttribute(
    'data-species',
    species
  );
  return { trigger, preview };
}

afterEach(cleanup);

test('an offer with no exclusive benefits keeps its message and permitted checkout', () => {
  const view = buildBillingView(account({ trialEligible: false }));
  renderView(view, { benefits: [] });
  expect(textOf(Handles.billingSubscribe)).toBe(`Become a ${OFFER_NAME}`);
  expect(screen.queryByTestId(Handles.billingBenefits)).toBeNull();
  expect(screen.getByText(SUBSCRIPTION_OFFER.product.description)).toBeTruthy();
  expect(screen.queryByTestId('pet-preview')).toBeNull();
  expect(screen.queryByRole('button', PREVIEW)).toBeNull();
});

test('previewing a dinosaur leaves the price and trial unchanged', () => {
  const subscribe = mock(NO_ACTIONS.subscribe);
  renderView(buildBillingView(account({})), {
    benefits: [PERMISSION.profileCustomizePet],
    actions: { ...NO_ACTIONS, subscribe },
  });
  fireEvent.click(priceRow('subscription_yearly'));
  flush();
  const terms = textOf(Handles.billingSubscribeTerms);
  expect(terms).toContain('$60.00 per year');
  const { trigger, preview } = trySpecies('stegosaurus');
  expect(preview.getByText(/Preview only.*won't be charged/)).toBeVisible();
  expect(preview.queryByTestId(Handles.billingSubscribe)).toBeNull();
  expect(preview.queryByTestId(Handles.billingManage)).toBeNull();
  expect(screen.queryByTestId('profile-save-pet')).toBeNull();
  fireEvent.click(preview.getByRole('button', { name: 'Back to billing' }));
  flush();
  expect(screen.queryByTestId('pet-preview')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(textOf(Handles.billingSubscribeTerms)).toBe(terms);
  expect(textOf(Handles.billingSubscribe)).toContain('7-day free trial');
  expect(subscribe).not.toHaveBeenCalled();
});

test('the wide preview traps Tab, closes with Escape and discards the look', () => {
  renderView(buildBillingView(account({})), { width: 1440 });
  const { trigger, preview } = openPreview();
  const close = preview.getByRole('button', { name: 'Close' });
  const back = preview.getByRole('button', { name: 'Back to billing' });
  close.focus();
  fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(back);
  fireEvent.keyDown(back, { key: 'Tab' });
  expect(document.activeElement).toBe(close);
  fireEvent.click(preview.getByTestId('pet-next-look'));
  flush();
  const changed = preview.getByTestId('pet-preview').getAttribute('aria-label');
  fireEvent.keyDown(close, { key: 'Escape' });
  flush();
  expect(document.activeElement).toBe(trigger);
  const reopened = openPreview().preview;
  expect(
    reopened.getByTestId('pet-preview').getAttribute('aria-label')
  ).not.toBe(changed);
  fireEvent.click(reopened.getByRole('button', { name: 'Close' }));
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('a live subscription points to the profile editor', () => {
  renderView(
    buildBillingView(account({ row: row('active'), canSubscribe: false }))
  );
  expect(
    screen.getByRole('link', { name: 'Open dinosaur studio' })
  ).toHaveAttribute('href', '/profile/avatar');
  expect(screen.queryByTestId('pet-preview')).toBeNull();
  expect(screen.queryByRole('button', PREVIEW)).toBeNull();
});

test('an offer with only the badge never advertises a dinosaur', () => {
  renderView(buildBillingView(account({})), {
    benefits: [PERMISSION.profileShowBadge],
  });
  expect(textOf(Handles.billingBenefits)).toContain('optional profile badge');
  expect(screen.queryByTestId('pet-preview')).toBeNull();
  expect(screen.queryByRole('button', PREVIEW)).toBeNull();
});

test('a guest can try a dinosaur before signing in', () => {
  const unlock = mock(NO_ACTIONS.unlock);
  renderView(buildBillingView(inputFor('guest', 'none', true, false)), {
    benefits: [PERMISSION.profileCustomizePet],
    actions: { ...NO_ACTIONS, unlock },
  });
  const { preview } = trySpecies('triceratops');
  expect(preview.queryByTestId(Handles.billingUnlock)).toBeNull();
  expect(unlock).not.toHaveBeenCalled();
  expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
});

describe('billing screen: subscription name', () => {
  test('localizing the subscription name changes the invitation without changing prices or checkout', () => {
    const i18n = setupI18n({
      locale: 'en',
      messages: { en: {}, fr: { 'offer.name': 'Patron' } },
    });
    const view = buildBillingView(account({ trialEligible: false }));
    renderView(view, { i18n });
    expect(textOf(Handles.billingSubscribe)).toBe(`Become a ${OFFER_NAME}`);
    const terms = textOf(Handles.billingSubscribeTerms);
    const prices = textOf(Handles.billingPricing);
    i18n.activate('fr');
    flush();
    expect(textOf(Handles.billingSubscribe)).toBe('Become a Patron');
    expect(textOf(Handles.billingBenefits)).toContain('What Patron includes');
    expect(textOf(Handles.billingSubscribeTerms)).toBe(terms);
    expect(textOf(Handles.billingPricing)).toBe(prices);
    expect(view.primary).toBe('subscribe');
  });

  test('a localized subscription keeps the same billing interval, management action and renewal date', () => {
    const i18n = setupI18n({
      locale: 'en',
      messages: { en: {}, fr: { 'offer.name': 'Patron' } },
    });
    const view = buildBillingView(
      account({ row: row('active'), canSubscribe: false })
    );
    renderView(view, { i18n });
    const renewal = textOf(Handles.billingStatus);
    expect(textOf(Handles.subscriptionEntitlement)).toBe(OFFER_NAME);
    i18n.activate('fr');
    flush();
    expect(textOf(Handles.subscriptionEntitlement)).toBe('Patron');
    expect(textOf(Handles.billingStatus)).toBe(renewal);
    expect(priceRow('subscription_monthly')).toHaveTextContent(
      'Your subscription'
    );
    expect(textOf(Handles.billingManage)).toBe('Manage subscription');
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
  });
});

describe('billing screen: what subscribing costs, beside the button', () => {
  test('the optional subscription offers cosmetics and keeps play free without ads', () => {
    renderView(buildBillingView(account({})));
    const benefits = textOf(Handles.billingBenefits);
    expect(benefits).toContain('optional profile badge');
    expect(benefits).toContain('Make your dinosaur avatar your own');
    expect(benefits).toContain(SUBSCRIPTION_OFFER.product.description);
    expect(benefits).not.toMatch(/unlimited|as many spaces|servers/i);
  });

  test('pausing sales hides offers but keeps a former customer’s billing history available', () => {
    renderView(buildBillingView(account({ canSubscribe: false })));
    expect(screen.queryByTestId(Handles.billingPricing)).toBeNull();
    expect(screen.queryByTestId(Handles.billingBenefits)).toBeNull();
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
    expect(screen.queryByTestId(Handles.billingUnlock)).toBeNull();
    expect(textOf(Handles.billingManage)).toBe('Manage subscription');
  });

  test('the trial button says what is charged after the trial and how often', () => {
    renderView(buildBillingView(account({})));
    expect(textOf(Handles.billingSubscribe)).toContain('7-day free trial');
    expect(textOf(Handles.billingSubscribeTerms)).toBe(
      'Then $7.00 per month. Cancel anytime.'
    );
  });

  test('a store price replaces the catalog price in the terms', () => {
    renderView(buildBillingView(account({})), {
      storePrices: { subscription_monthly: '£5.99' },
    });
    expect(textOf(Handles.billingSubscribeTerms)).toBe(
      'Then £5.99 per month. Cancel anytime.'
    );
    expect(textOf(Handles.billingPricing)).not.toContain('$');
  });
});

function expectPendingStorePrices(): void {
  expect(screen.getByText('Loading store prices…')).toBeTruthy();
  expect(textOf(Handles.billingScreen)).not.toContain('$');
  expect(screen.queryByTestId(Handles.billingSubscribeTerms)).toBeNull();
  expect(screen.getByTestId(Handles.billingSubscribe)).toBeDisabled();
}

describe('billing screen: in-app store quotes', () => {
  test('a store purchase waits for a real quote, including on retry', async () => {
    const first = Promise.withResolvers<readonly StoreProductOffer[]>();
    const second = Promise.withResolvers<readonly StoreProductOffer[]>();
    let attempts = 0;
    renderView(buildBillingView(account({})), {
      store: {
        loadProducts: () => (++attempts === 1 ? first : second).promise,
      },
    });
    expectPendingStorePrices();
    first.resolve([]);
    await first.promise;
    flush();
    expect(screen.getByTestId(Handles.billingSubscribe)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    flush();
    expectPendingStorePrices();
    expect(attempts).toBe(2);
    second.resolve([
      {
        priceKey: 'subscription_monthly',
        productId: 'monthly',
        displayPrice: '£5.99',
        currencyCode: 'GBP',
      },
    ]);
    await second.promise;
    flush();
    expect(textOf(Handles.billingSubscribeTerms)).toContain('£5.99 per month');
    expect(screen.getByTestId(Handles.billingSubscribe)).toBeEnabled();
  });

  test('a missing default quote requires choosing a billing interval before purchase', () => {
    renderView(buildBillingView(account({})), {
      storePrices: {
        subscription_monthly: '  ',
        subscription_yearly: '£50.99',
      },
    });
    expect(screen.getByTestId(Handles.billingSubscribe)).toBeDisabled();
    expect(screen.queryByTestId(Handles.billingSubscribeTerms)).toBeNull();
    expect(
      screen.queryByTestId(Handles.billingPrice('subscription_monthly'))
    ).toBeNull();
    expect(textOf(Handles.billingPricing)).toContain(
      'Choose a billing interval'
    );
    fireEvent.click(priceRow('subscription_yearly'));
    expect(textOf(Handles.billingSubscribeTerms)).toContain('£50.99 per year');
    expect(textOf(Handles.billingPricing)).not.toContain(
      'Choose a billing interval'
    );
    expect(screen.getByTestId(Handles.billingSubscribe)).toBeEnabled();
  });
});

describe('billing screen: access and checkout confirmation', () => {
  test('someone who cannot subscribe here is not quoted a price', () => {
    renderView(buildBillingView(inputFor('guest', 'none', true, false)));
    expect(screen.queryByTestId(Handles.billingSubscribeTerms)).toBeNull();
  });

  test('a payment that may have gone through does not lead with paying again', () => {
    const view = buildBillingView(
      account({ checkoutReturnedAtMs: NOW - CHECKOUT_CONFIRMING_MS })
    );
    renderView(view);
    expect(textOf(Handles.billingStatus)).toBe('Payment not confirmed yet');
    expect(
      screen.getByTestId(Handles.billingSubscribe).getAttribute('data-variant')
    ).not.toBe('solid');
    expect(
      screen.getByTestId(Handles.billingCheckAgain).getAttribute('data-variant')
    ).toBe('solid');
  });

  test('while a payment is being confirmed the status says so', () => {
    renderView(buildBillingView(account({ checkoutReturnedAtMs: NOW })));
    expect(textOf(Handles.billingStatus)).toBe('Confirming your payment…');
  });
});

describe('selected billing interval', () => {
  test('a live subscription names the selected billing interval in words', () => {
    renderView(buildBillingView(account({ row: row('active') })));
    expect(priceRow('subscription_monthly').textContent).toContain(
      'Your subscription'
    );
    expect(priceRow('subscription_yearly').textContent).not.toContain(
      'Your subscription'
    );
    expect(priceRow('subscription_yearly').textContent).toContain('Save');
  });

  test('a subscriber is not pitched the free trial again', () => {
    renderView(buildBillingView(account({ row: row('active') })));
    const pricing = textOf(Handles.billingPricing);
    expect(pricing).not.toContain('free trial');
    expect(pricing).toContain('cancel anytime from Manage subscription');
  });

  // regression: returning-subscriber-promised-free-trial
  test('an ended subscription shows today’s price without a second trial', () => {
    renderView(
      buildBillingView(
        account({ row: row('ended', false, PAST_END), trialEligible: false })
      )
    );
    expect(textOf(Handles.billingPricing)).not.toContain('Your subscription');
    expect(textOf(Handles.billingPricing)).not.toContain('free trial');
    expect(textOf(Handles.billingSubscribe)).not.toContain('free trial');
    expect(textOf(Handles.billingSubscribeTerms)).toBe(
      '$7.00 per month. Cancel anytime.'
    );
  });
});

describe('billing screen: each person has one free trial', () => {
  const PRICE_FROM_DAY_ONE = '$7.00 per month. Cancel anytime.';

  test('someone whose subscription ended is told the price from the first day and no trial anywhere', () => {
    renderView(buildBillingView(inputFor('account', 'ended', true, true)));
    expect(textOf(Handles.billingSubscribe)).toBe(`Become a ${OFFER_NAME}`);
    expect(textOf(Handles.billingSubscribeTerms)).toBe(PRICE_FROM_DAY_ONE);
    expect(textOf(Handles.billingScreen)).not.toContain('free trial');
  });

  test('without a trial the yearly option and a store price are told from the first day too', () => {
    renderView(buildBillingView(inputFor('account', 'ended', true, true)), {
      storePrices: {
        subscription_monthly: '£5.99',
        subscription_yearly: '£50.99',
      },
    });
    expect(textOf(Handles.billingSubscribeTerms)).toBe(
      '£5.99 per month. Cancel anytime.'
    );
    fireEvent.click(priceRow('subscription_yearly'));
    expect(textOf(Handles.billingSubscribeTerms)).toBe(
      '£50.99 per year. Cancel anytime.'
    );
    expect(textOf(Handles.billingScreen)).not.toContain('free trial');
  });

  test('a signed-in person is promised no trial until the server said one is left', () => {
    renderView(buildBillingView(account({ row: null, trialEligible: false })));
    expect(textOf(Handles.billingSubscribe)).toBe(`Become a ${OFFER_NAME}`);
    expect(textOf(Handles.billingSubscribeTerms)).toBe(PRICE_FROM_DAY_ONE);
    expect(textOf(Handles.billingScreen)).not.toContain('free trial');
  });

  test('a guest reads the offer for new subscribers and must sign in before subscribing', () => {
    renderView(buildBillingView(inputFor('guest', 'none', true, false)));
    expect(textOf(Handles.billingPricing)).toContain('7-day free trial');
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
  });
});

describe('billing screen: where the subscription is managed', () => {
  test('a live subscription is managed from the page foot, outside the scrolling body', () => {
    renderView(buildBillingView(account({ row: row('active') })));
    const manage = screen.getByTestId(Handles.billingManage);
    expect(manage.textContent).toContain('Manage subscription');
    expect(screen.getByTestId(Handles.billingScreen).contains(manage)).toBe(
      false
    );
  });

  test('a canceled subscription keeps the same way back to the portal', () => {
    renderView(buildBillingView(account({ row: row('active', true) })));
    expect(textOf(Handles.billingStatus)).toContain('Canceled');
    expect(
      screen
        .getByTestId(Handles.billingScreen)
        .contains(screen.getByTestId(Handles.billingManage))
    ).toBe(false);
  });

  test.each([390, 1440])(
    'feedback opens separately and can be dismissed without saving at %dpx',
    async (width) => {
      const save = mock(async () => undefined);
      const manage = mock(NO_ACTIONS.manage);
      const view = buildBillingView(
        account({ row: row('active', true), graceMs: 7 * DAY, online: false })
      );
      renderView(view, {
        width,
        actions: { ...NO_ACTIONS, manage },
        feedback: () => (
          <CancellationFeedbackForm saved={null} online={false} onSave={save} />
        ),
      });
      const status = textOf(Handles.billingStatus);
      expect(status).toContain('Canceled');
      expect(status).toContain('2026-10-08');
      expect(screen.queryByTestId('billing-feedback-reason')).toBeNull();
      expect(screen.queryByTestId('billing-feedback-comment')).toBeNull();
      const give = screen.getByRole('button', { name: 'Give feedback' });
      give.focus();
      fireEvent.click(give);
      const dialog = await screen.findByRole('dialog', { name: status });
      const comment = within(dialog).getByTestId('billing-feedback-comment');
      const draft = 'x'.repeat(CANCELLATION_COMMENT_LIMIT);
      comment.focus();
      fireEvent.input(comment, { target: { value: draft } });
      flush();
      expect(comment).toHaveValue(draft);
      expect(dialog).toHaveTextContent(
        `${draft.length} / ${CANCELLATION_COMMENT_LIMIT}`
      );
      expect(
        within(dialog).getByRole('heading', { name: status })
      ).toBeVisible();
      expect(
        within(dialog).getByText(/optional and will not change it/)
      ).toBeVisible();
      fireEvent.keyDown(comment, { key: 'Escape' });
      flush();
      expect(screen.queryByTestId('billing-feedback-comment')).toBeNull();
      expect(document.activeElement).toBe(give);
      expect(textOf(Handles.billingStatus)).toBe(status);
      expect(screen.getByTestId(Handles.billingManage)).toBeVisible();
      fireEvent.click(give);
      flush();
      expect(screen.getByTestId('billing-feedback-comment')).toHaveValue(draft);
      expect(save).not.toHaveBeenCalled();
      expect(manage).not.toHaveBeenCalled();
    }
  );

  test('a failed payment is fixed from the subscription card itself', () => {
    renderView(buildBillingView(account({ row: row('delinquent') })));
    const manage = screen.getByTestId(Handles.billingManage);
    expect(manage.textContent).toContain('Update payment method');
    expect(manage.getAttribute('data-variant')).toBe('solid');
    expect(screen.getByTestId(Handles.billingScreen).contains(manage)).toBe(
      true
    );
  });

  // regression: billing-portal-button-pushes-benefits-down
  test('the portal button that comes with a customer record stands below everything else', () => {
    renderView(buildBillingView(account({ hasCustomer: true })));
    const manage = screen.getByTestId(Handles.billingManage);
    for (const above of [
      screen.getByTestId(Handles.billingPricing),
      screen.getByTestId(Handles.billingBenefits),
      screen.getByText(/Payments are processed securely/),
    ])
      expect(
        above.compareDocumentPosition(manage) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
  });

  test('a former subscriber reaches billing history from the body', () => {
    renderView(
      buildBillingView(account({ row: row('ended', false, PAST_END) })),
      { whole: false }
    );
    expect(screen.getByTestId(Handles.billingManage)).toBeTruthy();
  });
});

describe('billing screen: a subscription that cannot be confirmed', () => {
  test('past grace the subscription is shown as paused, not as never held', () => {
    const view = buildBillingView(
      account({
        graceMs: 2 * DAY,
        row: { ...row('active', false, PAST_END), confirmed_at: PAST_END },
      })
    );
    expect(view.entitlement).toBe('none');
    renderView(view);
    expect(screen.getByText(`${OFFER_NAME} paused`)).toBeTruthy();
    expect(screen.queryByText('No subscription')).toBeNull();
    expect(textOf(Handles.subscriptionEntitlement)).toBe('Free');
    expect(screen.queryByTestId(Handles.billingSubscribe)).toBeNull();
  });
});
