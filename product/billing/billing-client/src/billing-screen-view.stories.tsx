import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import type { SubscriptionRow } from '@product/billing-shared/subscription-row';
import { offerBenefits } from '@product/permissions-shared/decide-for-actor';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BillingRequestError } from './billing-request-error';
import {
  BillingScreenView,
  type BillingScreenViewProps,
} from './billing-screen-view';
import type { BillingView, BillingViewInput } from './billing-view-model';
import { buildBillingView } from './billing-view-model';
import { CancellationFeedbackExample } from './cancellation-feedback.example';
import { OfferWelcomeModal } from './offer-welcome-modal';

const NOW = Date.parse('2026-11-02T12:00:00.000Z');
const DAY = 86_400_000;
const PERIOD_END = '2026-11-12T12:00:00.000Z';
const PAST_END = '2026-10-30T12:00:00.000Z';

const ACCOUNT: BillingViewInput = {
  canView: true,
  canSubscribe: true,
  canManage: true,
  subscribeUnlockLabel: null,
  hasCustomer: false,
  row: null,
  trialEligible: true,
  nowMs: NOW,
  graceMs: 0,
  confirmedAtMs: NOW,
  online: true,
  loading: false,
  checkoutReturnedAtMs: null,
};

function view(patch: Partial<BillingViewInput>): BillingView {
  const trialEligible = (patch.row ?? null) === null;
  return buildBillingView({ ...ACCOUNT, trialEligible, ...patch });
}

function subscriptionView(
  status: string,
  patch: Partial<SubscriptionRow> = {}
): BillingView {
  return view({
    hasCustomer: true,
    row: {
      status,
      price_key: 'subscription_monthly',
      current_period_end: PERIOD_END,
      cancel_at_period_end: 0,
      confirmed_at: null,
      ...patch,
    },
  });
}

const DATE_FORMAT = dateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const meta = {
  id: 'screens-billing',
  title: 'Screens/Account/Billing',
  component: BillingScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['view', 'offer', 'formatDate', 'actions'] },
  },
  args: {
    view: view({}),
    benefits: offerBenefits(DEFAULT_PERMISSION_POLICY),
    offer: SUBSCRIPTION_OFFER,
    locale: 'en-US',
    formatDate: (ms: number) => DATE_FORMAT.format(new Date(ms)),
    actions: {
      subscribe: fn(async () => undefined),
      manage: fn(async () => undefined),
      unlock: fn(),
      checkAgain: fn(),
    },
  },
} satisfies Meta<typeof BillingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** No subscription yet: the trial offer with what it costs afterwards under the button, then prices and benefits. */
export const NoSubscription: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId(Handles.billingBenefits)
    ).toHaveTextContent('free without ads');
    await expect(
      canvas.getByTestId(Handles.billingSubscribe)
    ).toHaveTextContent('7-day free trial');
    await expect(canvas.queryByTestId('pet-preview')).toBeNull();
  },
};

export const SalesPaused: Story = {
  args: { view: view({ canSubscribe: false, hasCustomer: true }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId(Handles.billingManage)
    ).toHaveTextContent('Manage subscription');
    await expect(canvas.queryByTestId(Handles.billingSubscribe)).toBeNull();
    await expect(canvas.queryByTestId(Handles.billingPricing)).toBeNull();
  },
};

/** The subscription is still loading, so the screen waits to show the offer. */
export const Loading: Story = {
  args: { view: view({ loading: true }) },
};

/** Checkout happens at the provider, so offline says so before the press. */
export const Offline: Story = {
  args: { view: view({ online: false }) },
};

/** Subscribing is denied with a way forward: its unlock replaces checkout. */
export const SignInToSubscribe: Story = {
  args: {
    view: view({
      canSubscribe: false,
      canManage: false,
      subscribeUnlockLabel: 'Sign in',
    }),
  },
};

/** Billing is switched off: no offer, no pricing, just the notice. */
export const Unavailable: Story = {
  args: { view: view({ canView: false, canSubscribe: false }) },
};

/** A checkout was started but never finished; it can be completed. */
export const CheckoutIncomplete: Story = {
  args: { view: subscriptionView('incomplete') },
};

/** Back from paying: the subscription has not shown yet, so nothing is offered. */
export const ConfirmingPayment: Story = {
  args: { view: view({ checkoutReturnedAtMs: NOW - 30_000 }) },
};

/** Still nothing long after paying: checking again leads, and starting another checkout steps back. */
export const PaymentUnconfirmed: Story = {
  args: { view: view({ checkoutReturnedAtMs: NOW - 10 * 60_000 }) },
};

/** A lost connection keeps the payment warning visible until the person can check again. */
export const PaymentUnconfirmedOffline: Story = {
  args: {
    view: view({ online: false, checkoutReturnedAtMs: NOW - 10 * 60_000 }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId(Handles.billingNotice)
    ).toHaveTextContent('Reconnect to check before paying again');
    await expect(canvas.queryByTestId(Handles.billingCheckAgain)).toBeNull();
    await expect(canvas.getByTestId(Handles.billingSubscribe)).toBeDisabled();
  },
};

/** On a free trial: the days left and its end date. */
export const Trialing: Story = { args: { view: subscriptionView('trialing') } };

/** A paying subscriber: renewal date, the selected billing interval in words, and the portal to manage or cancel it at the page's foot. */
export const Active: Story = { args: { view: subscriptionView('active') } };

/** The payment provider could not confirm the subscription past its period end: subscription entitlement lasts through grace while the app keeps checking. */
export const SubscriptionUnconfirmed: Story = {
  args: {
    view: buildBillingView({
      ...ACCOUNT,
      hasCustomer: true,
      graceMs: 7 * DAY,
      row: {
        status: 'active',
        price_key: 'subscription_monthly',
        current_period_end: PAST_END,
        cancel_at_period_end: 0,
        confirmed_at: PAST_END,
      },
    }),
  },
};

/** Grace ran out without a confirmation: the subscription is shown as paused, the subscription is kept and nothing offers a second payment. */
export const SubscriptionUnconfirmedPastGrace: Story = {
  args: {
    view: buildBillingView({
      ...ACCOUNT,
      hasCustomer: true,
      graceMs: 2 * DAY,
      row: {
        status: 'active',
        price_key: 'subscription_monthly',
        current_period_end: PAST_END,
        cancel_at_period_end: 0,
        confirmed_at: PAST_END,
      },
    }),
  },
};

/** Yearly credit left over from a change of billing interval shows above the actions. */
export const ActiveWithCredit: Story = {
  args: {
    view: subscriptionView('active', {
      price_key: 'subscription_yearly',
      credit_cents: 1250,
    }),
  },
};

function FeedbackStory(props: {
  readonly args: BillingScreenViewProps;
  readonly children: JSX.Element;
}) {
  return (
    <BillingScreenView
      view={props.args.view}
      benefits={props.args.benefits}
      offer={props.args.offer}
      locale={props.args.locale}
      formatDate={props.args.formatDate}
      actions={props.args.actions}
      welcome={props.args.welcome}
      cancellationFeedback={props.children}
    />
  );
}

async function openFeedback(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await expect(canvas.queryByTestId('billing-feedback-comment')).toBeNull();
  await userEvent.click(
    await canvas.findByRole('button', { name: 'Give feedback' })
  );
  const page = within(canvasElement.ownerDocument.body);
  return within(
    await page.findByRole('dialog', { name: /Canceled.*Nov 15, 2026/ })
  );
}

/** Canceled but still paid up: the last day of the subscription entitlement, with the portal still at the page's foot. */
export const Canceling: Story = {
  render: (args) => (
    <FeedbackStory args={args}>
      <CancellationFeedbackExample />
    </FeedbackStory>
  ),
  args: {
    view: buildBillingView({
      ...ACCOUNT,
      hasCustomer: true,
      graceMs: 3 * DAY,
      row: {
        status: 'active',
        price_key: 'subscription_monthly',
        current_period_end: PERIOD_END,
        cancel_at_period_end: 1,
        confirmed_at: null,
      },
    }),
  },
};

/** The answer is saved here and waits to be shared with the team. */
export const CancellationFeedbackWaiting: Story = {
  args: { ...Canceling.args },
  render: (args) => (
    <FeedbackStory args={args}>
      <CancellationFeedbackExample
        delivery="pending"
        saved={{ reason: 'price', comment: 'Maybe next season.' }}
      />
    </FeedbackStory>
  ),
  play: async ({ canvasElement }) => {
    const form = await openFeedback(canvasElement);
    await expect(form.getByTestId('billing-feedback-saved')).toHaveTextContent(
      'Waiting to share'
    );
  },
};

/** The answer reached the team: a thank-you replaces the waiting note. */
export const CancellationFeedbackShared: Story = {
  args: { ...Canceling.args },
  render: (args) => (
    <FeedbackStory args={args}>
      <CancellationFeedbackExample
        delivery="confirmed"
        saved={{ reason: 'price', comment: 'Maybe next season.' }}
      />
    </FeedbackStory>
  ),
  play: async ({ canvasElement }) => {
    const form = await openFeedback(canvasElement);
    await expect(form.getByTestId('billing-feedback-saved')).toHaveTextContent(
      'Thank you'
    );
  },
};

/** The optional answer is saved on this device while its connection is away. */
export const CancellationFeedbackOffline: Story = {
  args: { ...Canceling.args },
  render: (args) => (
    <FeedbackStory args={args}>
      <CancellationFeedbackExample
        online={false}
        delivery="pending"
        saved={{ reason: 'low usage', comment: 'Less time to play.' }}
      />
    </FeedbackStory>
  ),
  play: async ({ canvasElement }) => {
    const form = await openFeedback(canvasElement);
    await expect(form.getByTestId('billing-feedback-saved')).toHaveTextContent(
      'when the connection returns'
    );
  },
};

/** A failed save retains the answer and says so in a toast with a retry. */
export const CancellationFeedbackFailure: Story = {
  args: { ...Canceling.args },
  render: (args) => (
    <FeedbackStory args={args}>
      <CancellationFeedbackExample fail />
    </FeedbackStory>
  ),
  play: async ({ canvasElement }) => {
    const canvas = await openFeedback(canvasElement);
    await userEvent.type(
      await canvas.findByTestId('billing-feedback-comment'),
      'Taking a break from games.'
    );
    await userEvent.click(await canvas.findByTestId('billing-feedback-save'));
    await expect(
      await within(canvasElement.ownerDocument.body).findByRole('alert')
    ).toHaveTextContent('Your answer is still here');
    await expect(
      await canvas.findByTestId('billing-feedback-comment')
    ).toHaveValue('Taking a break from games.');
  },
};

/** The last payment failed: an error notice and update-payment as primary. */
export const PaymentFailed: Story = {
  args: { view: subscriptionView('delinquent') },
};

/** The subscription ended: it can be started again at once, at its price from the first day, because each person has one free trial. */
export const Ended: Story = {
  args: { view: subscriptionView('ended', { current_period_end: PAST_END }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId(Handles.billingSubscribe)
    ).toHaveTextContent(`Become a ${OFFER_NAME}`);
    await expect(
      canvas.getByTestId(Handles.billingSubscribeTerms)
    ).toHaveTextContent(/^\$7\.00 per month\. Cancel anytime\.$/);
    await expect(
      canvas.getByTestId(Handles.billingScreen)
    ).not.toHaveTextContent(/free trial/i);
  },
};

/** No subscription is on record, but the free trial was used or is not known to be left: no trial is promised. */
export const FreeTrialUsed: Story = {
  args: { view: view({ hasCustomer: true, trialEligible: false }) },
};

/** The provider cannot be reached: a toast says nothing was charged. */
export const CheckoutProviderUnavailable: Story = {
  args: {
    actions: {
      subscribe: fn(async () => {
        throw new BillingRequestError(
          'provider_unavailable',
          'billing checkout failed (503)'
        );
      }),
      manage: fn(async () => undefined),
      unlock: fn(),
      checkAgain: fn(),
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId(Handles.billingSubscribe));
    await expect(args.actions.subscribe).toHaveBeenCalled();
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId('toast')
    ).toHaveTextContent('Nothing was charged');
  },
};

/** A lost connection is a plain failure toast with a way to try again. */
export const CheckoutUnexpectedFailure: Story = {
  ...CheckoutProviderUnavailable,
  args: {
    actions: {
      ...CheckoutProviderUnavailable.args?.actions,
      subscribe: fn(async () => {
        throw new Error('Connection lost');
      }),
      manage: fn(async () => undefined),
      unlock: fn(),
      checkAgain: fn(),
    },
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId(Handles.billingSubscribe)
    );
    await expect(args.actions.subscribe).toHaveBeenCalled();
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId('toast')
    ).toHaveTextContent("Couldn't open checkout");
  },
};

/** The whole app is covered, and only waits, while checkout is prepared. */
export const OpeningCheckout: Story = {
  args: {
    actions: {
      subscribe: fn(() => Promise.withResolvers<void>().promise),
      manage: fn(async () => undefined),
      unlock: fn(),
      checkAgain: fn(),
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId(Handles.billingSubscribe)
    );
  },
};

/** Back from a paid checkout: a one-time welcome over the offer. */
export const OfferWelcome: Story = {
  args: { view: subscriptionView('active') },
  render: (args) => (
    <BillingScreenView
      view={args.view}
      benefits={args.benefits}
      offer={args.offer}
      locale={args.locale}
      formatDate={args.formatDate}
      actions={args.actions}
      cancellationFeedback={args.cancellationFeedback}
      welcome={
        <OfferWelcomeModal benefits={args.benefits} open onClose={fn()} />
      }
    />
  ),
};

/** In the store-billed app: Restore purchases sits under the offer. */
export const NoSubscriptionWithRestore: Story = {
  args: {
    actions: {
      subscribe: fn(async () => undefined),
      manage: fn(async () => undefined),
      unlock: fn(),
      checkAgain: fn(),
      restore: fn(async () => 'empty' as const),
    },
  },
};

/** The billing portal is being prepared: the app waits, as for checkout. */
export const OpeningBillingPortal: Story = {
  args: {
    view: subscriptionView('active'),
    actions: {
      subscribe: fn(async () => undefined),
      manage: fn(() => Promise.withResolvers<void>().promise),
      unlock: fn(),
      checkAgain: fn(),
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId(Handles.billingManage)
    );
  },
};

/** The billing portal cannot be reached: a toast says nothing was charged and offers another try. */
export const BillingPortalUnavailable: Story = {
  args: {
    view: subscriptionView('active'),
    actions: {
      subscribe: fn(async () => undefined),
      manage: fn(async () => {
        throw new BillingRequestError(
          'provider_unavailable',
          'billing portal failed (503)'
        );
      }),
      unlock: fn(),
      checkAgain: fn(),
    },
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId(Handles.billingManage)
    );
    await expect(args.actions.manage).toHaveBeenCalled();
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId('toast')
    ).toHaveTextContent('Nothing was charged');
  },
};

/** A store purchase must wait for the device's price quote. */
export const StorePricesLoading: Story = {
  args: { storePricesLoading: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId(Handles.billingSubscribe)
    ).toBeDisabled();
    await expect(
      canvas.queryByTestId(Handles.billingSubscribeTerms)
    ).toBeNull();
  },
};

/** In the store-billed app the store's own prices are quoted, under the button and in the offer. */
export const StorePrices: Story = {
  args: {
    storePrices: {
      subscription_monthly: '£5.99',
      subscription_yearly: '£50.99',
    },
    actions: {
      subscribe: fn(async () => undefined),
      manage: fn(async () => undefined),
      unlock: fn(),
      checkAgain: fn(),
      restore: fn(async () => 'restored' as const),
    },
  },
};

/** The trial ends tomorrow: one day left, in the singular. */
export const TrialLastDay: Story = {
  args: {
    view: subscriptionView('trialing', {
      current_period_end: new Date(NOW + DAY).toISOString(),
    }),
  },
};

/** The subscription ended but its paid days are not used up: the last day of the subscription entitlement is told. */
export const EndedWithAccess: Story = {
  args: {
    view: view({
      hasCustomer: true,
      graceMs: 7 * DAY,
      row: {
        status: 'ended',
        price_key: 'subscription_monthly',
        current_period_end: PAST_END,
        cancel_at_period_end: 0,
        confirmed_at: null,
      },
    }),
  },
};

/** The app store did not answer with its prices: nothing can be bought until Try again reads them. */
export const StorePricesFailed: Story = {
  args: { storePricesError: true, onRetryStorePrices: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Try again' })
    );
    await expect(args.onRetryStorePrices).toHaveBeenCalledOnce();
  },
};

/** A payment on the subscription is in dispute: the subscription card says so and who can settle it. */
export const PaymentDisputed: Story = {
  args: {
    view: subscriptionView('active', {
      disputed_at: '2026-10-31T09:00:00.000Z',
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/open payment dispute/)
    ).toBeVisible();
  },
};
