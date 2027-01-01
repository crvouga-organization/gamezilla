import { createSteadySignal } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import { currencyForLocale } from '@platform/payments-shared/regional-pricing';
import {
  Action,
  type Operation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useDeviceBack } from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import {
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { OfferBenefit } from '@product/permissions-shared/decide-for-actor';
import { Handles } from '@product/test-ids-shared/handles';
import { type JSX, mergeProps } from '@solidjs/web';
import { children, createMemo, createSignal, Show } from 'solid-js';
import { BillingBenefits, BillingPricing } from './billing-offer-sections';
import { NotRenewingLine } from './billing-status-line';
import type {
  BillingView,
  OfferedPrice,
  PriceSummary,
} from './billing-view-model';
import {
  formatMinorUnits,
  HELD_SUBSCRIPTION,
  offeredPrice,
  summarizeOffer,
} from './billing-view-model';
import type { BillingActions } from './subscription-actions';
import {
  BillingManagement,
  BillingManagementDecision,
} from './subscription-actions';
import { SubscriptionCard } from './subscription-card';
import { useStoreRestore } from './use-store-restore';

export type BillingScreenViewProps = {
  readonly benefits: readonly OfferBenefit[];
  /** What to show, from `buildBillingView`. */
  readonly view: BillingView;
  readonly offer: SubscriptionOffer;
  /** Locale for formatting prices and credit. */
  readonly locale: string;
  /** Full device locale for selecting a hosted offer currency. */
  readonly billingLocale?: string | undefined;
  /** Formats a subscription date for the status line. */
  readonly formatDate: (ms: number) => string;
  /** Subscribe and manage return promises: their buttons show progress. */
  readonly actions: BillingActions;
  /** Optional, independent feedback after the subscription has been canceled. */
  readonly cancellationFeedback?:
    | ((done: () => void) => JSX.Element)
    | undefined;
  /** The one-time welcome, once a live subscription is showing. */
  readonly welcome?: JSX.Element;
  /** Store-localized display prices keyed by offer priceKey on native platforms. */
  readonly storePrices?: Readonly<Record<string, string>> | undefined;
  /** The store is still quoting these prices, including during a retry. */
  readonly storePricesLoading?: boolean | undefined;
  /** True when native store prices failed to load. */
  readonly storePricesError?: boolean | undefined;
  /** Retry loading native store prices. */
  readonly onRetryStorePrices?: (() => void) | undefined;
};

type BillingOffer = {
  readonly prices: () => readonly PriceSummary[];
  readonly selectedPriceKey: () => string;
  readonly selectPrice: (priceKey: string) => void;
  readonly selectedCurrency: () => string | undefined;
  readonly trialDays: () => number;
  readonly creditAmount: () => string | null;
  readonly subscribePrice: () => OfferedPrice | null;
};

function useBillingOffer(props: BillingScreenViewProps): BillingOffer {
  const [chosenKey, setChosenKey] = createSignal(props.offer.defaultPriceKey);
  const selectedPriceKey = (): string => {
    const key = chosenKey();
    return Object.hasOwn(props.offer.prices, key)
      ? key
      : props.offer.defaultPriceKey;
  };
  const preferredCurrency = (): string | undefined =>
    props.storePrices !== undefined
      ? undefined
      : currencyForLocale(props.billingLocale ?? props.locale, props.offer);
  const prices = createMemo(() => {
    if (props.storePricesLoading || props.storePricesError) return [];
    const catalog = summarizeOffer(props.offer, preferredCurrency());
    const quotes = props.storePrices;
    return quotes === undefined
      ? catalog
      : catalog.filter((price) => quotes[price.key]?.trim());
  });
  const defaultPrice = () => props.offer.prices[props.offer.defaultPriceKey];
  const selectedSpec = () =>
    props.offer.prices[selectedPriceKey()] ?? defaultPrice();
  return {
    prices,
    selectedPriceKey,
    selectPrice: setChosenKey,
    selectedCurrency: () =>
      props.storePrices !== undefined
        ? undefined
        : (prices().find((price) => price.key === selectedPriceKey())
            ?.currency ?? preferredCurrency()),
    trialDays: () =>
      props.view.trialOffered ? (selectedSpec()?.trialPeriodDays ?? 0) : 0,
    creditAmount: () =>
      props.view.creditCents <= 0
        ? null
        : formatMinorUnits(
            props.view.creditCents,
            props.view.currency ?? defaultPrice()?.currency ?? 'usd',
            props.locale
          ),
    subscribePrice: () =>
      offeredPrice(
        prices(),
        selectedPriceKey(),
        props.locale,
        props.storePrices
      ),
  };
}

function PaymentsNote(): JSX.Element {
  return (
    <Narrative purpose="annotation">
      <Trans>
        Payments are processed securely by our billing provider. We never see
        your card details.
      </Trans>
    </Narrative>
  );
}

function OptionalFeedback(props: {
  readonly billing: BillingScreenViewProps;
}): JSX.Element {
  const showsCancellation = () => {
    const view = props.billing.view;
    return (
      (view.state === 'canceling' || view.state === 'ended') &&
      view.notice !== 'confirming' &&
      view.notice !== 'unconfirmed' &&
      view.notice !== 'unavailable'
    );
  };
  return (
    <Show
      when={showsCancellation() && props.billing.cancellationFeedback}
      keyed
    >
      {(render) => <FeedbackAction billing={props.billing} render={render} />}
    </Show>
  );
}

function FeedbackAction(props: {
  readonly billing: BillingScreenViewProps;
  readonly render: NonNullable<BillingScreenViewProps['cancellationFeedback']>;
}): JSX.Element {
  const launcher = useContinuation();
  const close = (): void => {
    setOpen(false);
    launcher.resume();
  };
  const form = children(() => props.render(close));
  const [open, setOpen] = createSteadySignal(form, () => false);
  useDeviceBack(() => (open() ? close : undefined), '/more');
  return (
    <Show when={form()}>
      <Action
        purpose="support"
        task="reveal"
        opens="dialog"
        expanded={open()}
        label={<Trans>Give feedback</Trans>}
        run={() => setOpen(true)}
        continuation={launcher}
        dataSet={{ testid: 'billing-feedback-open' }}
      />
      <Surface
        purpose="form"
        visible={open()}
        onClose={close}
        title={
          <NotRenewingLine
            view={props.billing.view}
            formatDate={props.billing.formatDate}
          />
        }
      >
        <Show when={open()}>{form()}</Show>
      </Surface>
    </Show>
  );
}

type SubscriptionPanelProps = {
  readonly billing: BillingScreenViewProps;
  readonly offer: BillingOffer;
  readonly restore: Operation;
};

function SubscriptionPanel(props: SubscriptionPanelProps): JSX.Element {
  const hasSubscription = (): boolean =>
    HELD_SUBSCRIPTION.has(props.billing.view.state);
  const canChooseInterval = (): boolean =>
    !hasSubscription() && props.billing.view.primary === 'subscribe';
  return (
    <Section purpose="document">
      <SubscriptionCard
        view={props.billing.view}
        trialDays={props.offer.trialDays()}
        formatDate={props.billing.formatDate}
        actions={props.billing.actions}
        restore={props.restore}
        creditAmount={props.offer.creditAmount()}
        price={props.offer.subscribePrice()}
        selectedPriceKey={props.offer.selectedPriceKey()}
        selectedCurrency={props.offer.selectedCurrency()}
        storePricesError={props.billing.storePricesError}
      />
      <OptionalFeedback billing={props.billing} />
      <Show when={props.billing.view.showPricing}>
        <Show
          when={!props.billing.storePricesLoading}
          fallback={
            <Loading
              scope="section"
              awaiting="list"
              caption={<Trans>Loading store prices…</Trans>}
            />
          }
        >
          <BillingPricing
            prices={props.offer.prices()}
            locale={props.billing.locale}
            currentPriceKey={
              hasSubscription() ? props.billing.view.priceKey : null
            }
            selectedPriceKey={
              canChooseInterval() ? props.offer.selectedPriceKey() : undefined
            }
            onSelectPrice={
              canChooseInterval() ? props.offer.selectPrice : undefined
            }
            trialDays={props.offer.trialDays()}
            hasSubscription={hasSubscription()}
            storePrices={props.billing.storePrices}
            storePricesError={
              props.billing.storePricesError ||
              props.offer.prices().length === 0
            }
            onRetryStorePrices={props.billing.onRetryStorePrices}
          />
        </Show>
      </Show>
    </Section>
  );
}

/**
 * The billing screen's body: the offer and its prices, then the subscription
 * benefits. On a wide screen the two sit side by side. The way to the billing
 * portal comes last, below both.
 */
export function BillingScreenBody(source: BillingScreenViewProps): JSX.Element {
  const restore = useStoreRestore(source);
  const props = mergeProps(source, {
    get view() {
      return restore.view();
    },
  });
  const offer = useBillingOffer(props);
  return (
    <Section purpose="document" testId={Handles.billingScreen}>
      <Show
        when={props.view.state !== 'loading'}
        fallback={
          <Loading
            scope="page"
            caption={<Trans>Checking your subscription…</Trans>}
            dataSet={{ testid: Handles.billingStatus, state: 'loading' }}
          />
        }
      >
        <Related relationship="observer">
          <SubscriptionPanel
            billing={props}
            offer={offer}
            restore={restore.button}
          />
          <Section purpose="document">
            <Show when={props.view.showPricing}>
              <BillingBenefits
                benefits={props.benefits}
                active={props.view.entitlement === 'active'}
              />
              <PaymentsNote />
            </Show>
          </Section>
        </Related>
        <BillingManagement view={props.view} actions={props.actions} />
      </Show>
    </Section>
  );
}

/**
 * `/more/billing`, presentational: the Settings breadcrumb and a whole-body
 * scroll around the offer, prices and benefits, so they never clip on a short
 * phone. A live subscription is managed from the page's foot. Every subscription
 * state is a `BillingView`; `BillingScreen` builds it from the synced
 * subscription row and the permission system's decisions.
 */
export function BillingScreenView(props: BillingScreenViewProps): JSX.Element {
  const body = (
    <BillingScreenBody
      benefits={props.benefits}
      view={props.view}
      offer={props.offer}
      locale={props.locale}
      billingLocale={props.billingLocale}
      formatDate={props.formatDate}
      actions={props.actions}
      storePrices={props.storePrices}
      storePricesLoading={props.storePricesLoading}
      storePricesError={props.storePricesError}
      onRetryStorePrices={props.onRetryStorePrices}
      cancellationFeedback={props.cancellationFeedback}
    />
  );
  return (
    <Page
      purpose="directory"
      route="billing"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Billing</Trans> },
      ]}
      decision={
        <BillingManagementDecision view={props.view} actions={props.actions} />
      }
    >
      {body}
      {props.welcome}
    </Page>
  );
}
