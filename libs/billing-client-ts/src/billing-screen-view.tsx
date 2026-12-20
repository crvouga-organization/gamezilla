import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { PlusMembershipOffer } from '@pkgs/billing-root-shared-ts/offer';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Page,
  type ScreenRefreshHandler,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Related, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

import { BillingBenefits, BillingPricing } from './billing-offer-sections';
import type { BillingActions } from './billing-plan-actions';
import {
  BillingManagement,
  BillingManagementDecision,
} from './billing-plan-actions';
import { BillingPlanCard } from './billing-plan-card';
import type {
  BillingView,
  MembershipState,
  OfferedPrice,
  PriceSummary,
} from './billing-view-model';
import {
  formatMinorUnits,
  offeredPrice,
  summarizeOffer,
} from './billing-view-model';

export type BillingScreenViewProps = {
  /** What to show, from `buildBillingView`. */
  readonly view: BillingView;
  readonly offer: PlusMembershipOffer;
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
};

const HELD_PLAN: ReadonlySet<MembershipState> = new Set<MembershipState>([
  'trialing',
  'active',
  'canceling',
  'delinquent',
]);

type BillingOffer = {
  readonly prices: () => readonly PriceSummary[];
  readonly trialDays: () => number;
  readonly creditAmount: () => string | null;
  readonly subscribePrice: () => OfferedPrice | null;
};

function useBillingOffer(props: BillingScreenViewProps): BillingOffer {
  const prices = createMemo(() => summarizeOffer(props.offer));
  const defaultPrice = () => props.offer.prices[props.offer.defaultPriceKey];
  return {
    prices,
    trialDays: () => defaultPrice()?.trialPeriodDays ?? 0,
    creditAmount: () =>
      props.view.creditCents <= 0
        ? null
        : formatMinorUnits(
            props.view.creditCents,
            defaultPrice()?.currency ?? 'usd',
            props.locale
          ),
    subscribePrice: () =>
      offeredPrice(
        prices(),
        props.offer.defaultPriceKey,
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
  return (
    <Section purpose="document">
      <BillingPlanCard
        view={props.billing.view}
        trialDays={props.offer.trialDays()}
        formatDate={props.billing.formatDate}
        actions={props.billing.actions}
        creditAmount={props.offer.creditAmount()}
        price={props.offer.subscribePrice()}
      />
      <Show when={props.billing.view.showPricing}>
        <BillingPricing
          prices={props.offer.prices()}
          locale={props.billing.locale}
          currentPriceKey={props.billing.view.priceKey}
          trialDays={props.offer.trialDays()}
          member={HELD_PLAN.has(props.billing.view.state)}
          storePrices={props.billing.storePrices}
        />
      </Show>
      <BillingManagement
        view={props.billing.view}
        actions={props.billing.actions}
      />
    </Section>
  );
}

/**
 * The billing screen's body: the plan and its prices, then what Plus
 * includes. On a wide screen the two sit side by side.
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
              <BillingBenefits />
              <PaymentsNote />
            </Show>
            {props.cancellationFeedback}
          </Section>
        </Related>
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
        view={props.view}
        offer={props.offer}
        locale={props.locale}
        formatDate={props.formatDate}
        actions={props.actions}
        storePrices={props.storePrices}
        cancellationFeedback={props.cancellationFeedback}
      />
      {props.welcome}
    </Page>
  );
}
