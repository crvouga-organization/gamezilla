import { Trans } from '@platform/lingui-solid-client/macro';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import { currencyForLocale } from '@platform/payments-shared/regional-pricing';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  Page,
  type ScreenRefreshHandler,
} from '@platform/ui-semantic-client/semantic-page';
import {
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';

import { BillingBenefits, BillingPricing } from './billing-offer-sections';
import type { BillingActions } from './billing-plan-actions';
import {
  BillingManagement,
  BillingManagementDecision,
} from './billing-plan-actions';
import { BillingPlanCard } from './billing-plan-card';
import type {
  BillingView,
  OfferedPrice,
  PriceSummary,
} from './billing-view-model';
import {
  formatMinorUnits,
  HELD_PLAN,
  offeredPrice,
  summarizeOffer,
} from './billing-view-model';
import type { MembershipBenefit } from './membership-benefits';

export type BillingScreenViewProps = {
  readonly benefits: readonly MembershipBenefit[];
  /** What to show, from `buildBillingView`. */
  readonly view: BillingView;
  readonly offer: SubscriptionOffer;
  /** Locale for prices and credit. */
  readonly locale: string;
  /** Formats a membership date for the status line. */
  readonly formatDate: (ms: number) => string;
  /** Subscribe and manage return promises: their buttons show progress. */
  readonly actions: BillingActions;
  /** Optional, independent feedback after the membership has been canceled. */
  readonly cancellationFeedback?: JSX.Element;
  /** The one-time welcome, once a live membership is showing. */
  readonly welcome?: JSX.Element;
  /** Pull-to-refresh handler for membership status. */
  readonly onRefresh?: ScreenRefreshHandler | undefined;
  /** Store-localized display prices keyed by offer priceKey on native platforms. */
  readonly storePrices?: Readonly<Record<string, string>> | undefined;
  /** The store is still quoting these plans, including during a retry. */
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
      : currencyForLocale(props.locale, props.offer);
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

function BillingPlan(props: {
  readonly billing: BillingScreenViewProps;
  readonly offer: BillingOffer;
}): JSX.Element {
  const member = (): boolean => HELD_PLAN.has(props.billing.view.state);
  const canChoosePlan = (): boolean =>
    !member() && props.billing.view.primary === 'subscribe';
  return (
    <Section purpose="document">
      <BillingPlanCard
        view={props.billing.view}
        trialDays={props.offer.trialDays()}
        formatDate={props.billing.formatDate}
        actions={props.billing.actions}
        creditAmount={props.offer.creditAmount()}
        price={props.offer.subscribePrice()}
        selectedPriceKey={props.offer.selectedPriceKey()}
        selectedCurrency={props.offer.selectedCurrency()}
        storePricesError={props.billing.storePricesError}
      />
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
            currentPriceKey={member() ? props.billing.view.priceKey : null}
            selectedPriceKey={
              canChoosePlan() ? props.offer.selectedPriceKey() : undefined
            }
            onSelectPrice={
              canChoosePlan() ? props.offer.selectPrice : undefined
            }
            trialDays={props.offer.trialDays()}
            member={member()}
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
 * The billing screen's body: the plan and its prices, then the membership
 * benefits. On a wide screen the two sit side by side. The way to the billing
 * portal comes last, below both.
 */
export function BillingScreenBody(props: BillingScreenViewProps): JSX.Element {
  const offer = useBillingOffer(props);
  return (
    <Section purpose="document" testId={Handles.billingScreen}>
      <Show
        when={props.view.state !== 'loading'}
        fallback={
          <Loading
            scope="page"
            caption={<Trans>Checking your membership…</Trans>}
            dataSet={{ testid: Handles.billingStatus, state: 'loading' }}
          />
        }
      >
        <Related relationship="observer">
          <BillingPlan billing={props} offer={offer} />
          <Section purpose="document">
            <Show when={props.view.showPricing}>
              <Show when={props.benefits.length > 0}>
                <BillingBenefits benefits={props.benefits} />
              </Show>
              <PaymentsNote />
            </Show>
            {props.cancellationFeedback}
          </Section>
        </Related>
        <BillingManagement view={props.view} actions={props.actions} />
      </Show>
    </Section>
  );
}

/**
 * `/more/billing`, presentational: the Settings breadcrumb and a whole-body
 * scroll around the plan, prices and benefits, so they never clip on a short
 * phone. A live membership is managed from the page's foot. Every membership
 * state is a `BillingView`; `BillingScreen` builds it from the synced
 * membership row and the permission system's decisions.
 */
export function BillingScreenView(props: BillingScreenViewProps): JSX.Element {
  return (
    <Page
      purpose="directory"
      route="billing"
      onRefresh={props.onRefresh}
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Billing</Trans> },
      ]}
      decision={
        <BillingManagementDecision view={props.view} actions={props.actions} />
      }
    >
      <BillingScreenBody
        benefits={props.benefits}
        view={props.view}
        offer={props.offer}
        locale={props.locale}
        formatDate={props.formatDate}
        actions={props.actions}
        storePrices={props.storePrices}
        storePricesLoading={props.storePricesLoading}
        storePricesError={props.storePricesError}
        onRetryStorePrices={props.onRetryStorePrices}
        cancellationFeedback={props.cancellationFeedback}
      />
      {props.welcome}
    </Page>
  );
}
