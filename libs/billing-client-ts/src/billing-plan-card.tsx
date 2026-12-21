import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Heading,
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Alert,
  Alerts,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Status,
  type StatusMeaning,
} from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';

import type { BillingActions } from './billing-plan-actions';
import { BillingPlanActions, CheckAgainButton } from './billing-plan-actions';
import { BillingStatusLine } from './billing-status-line';
import type {
  BillingNotice,
  BillingTier,
  BillingView,
  MembershipState,
  OfferedPrice,
} from './billing-view-model';

type PlanCardProps = {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly formatDate: (ms: number) => string;
  readonly actions: BillingActions;
  /** Formatted Plus credit, or `null` when there is none to show. */
  readonly creditAmount: string | null;
  /** The price subscribing starts at, or `null` when the offer has none. */
  readonly price: OfferedPrice | null;
  readonly selectedPriceKey?: string | undefined;
  readonly selectedCurrency?: string | undefined;
  readonly storePricesError?: boolean | undefined;
};

const TIER_INTENT: Record<BillingTier, StatusMeaning> = {
  free: 'info',
  paid: 'membership',
};

function TierChip(props: { readonly tier: BillingTier }): JSX.Element {
  return (
    <Status
      subject={props.tier === 'paid' ? 'entitlement' : 'fact'}
      meaning={TIER_INTENT[props.tier]}
      dataSet={{ testid: Handles.billingTier, tier: props.tier }}
      label={
        <Phrase purpose="subscription">
          <Show when={props.tier === 'paid'} fallback={<Trans>Free</Trans>}>
            <Trans>Plus</Trans>
          </Show>
        </Phrase>
      }
    />
  );
}

const PAUSED: ReadonlySet<MembershipState> = new Set<MembershipState>([
  'trialing',
  'active',
]);

function PlanTitle(props: { readonly view: BillingView }): JSX.Element {
  return (
    <Switch>
      <Match when={props.view.tier === 'paid'}>
        <Trans>Plus</Trans>
      </Match>
      <Match when={PAUSED.has(props.view.state)}>
        <Trans>Plus paused</Trans>
      </Match>
      <Match when={props.view.tier === 'free'}>
        <Trans>Free plan</Trans>
      </Match>
    </Switch>
  );
}

function CreditLine(props: {
  readonly cents: number;
  readonly amount: string;
}): JSX.Element {
  const amount = (): string => props.amount;
  return (
    <Narrative
      purpose="explanation"
      testId={Handles.billingCredit}
      dataSet={{ 'credit-cents': String(props.cents) }}
    >
      <Trans>Plus credit · {amount()} left from your yearly plan</Trans>
    </Narrative>
  );
}

const PASSING_NOTICES: ReadonlySet<BillingNotice | null> =
  new Set<BillingNotice | null>(['offline', 'confirming', 'unconfirmed']);

function passes(view: BillingView): boolean {
  return PASSING_NOTICES.has(view.notice);
}

function PassingNotice(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): JSX.Element {
  return (
    <Alerts scope="page" lifetime="condition">
      <Show when={passes(props.view)}>
        <Section purpose="actions">
          <PlanNotice view={props.view} />
          <Show when={props.view.checkAgain}>
            <CheckAgainButton actions={props.actions} />
          </Show>
        </Section>
      </Show>
    </Alerts>
  );
}

function PlanNotice(props: { readonly view: BillingView }): JSX.Element {
  return (
    <Show when={props.view.notice}>
      {(notice) => (
        <Alert
          severity={notice() === 'delinquent' ? 'error' : 'info'}
          dataSet={{ testid: Handles.billingNotice, notice: notice() }}
        >
          <Switch>
            <Match when={notice() === 'offline'}>
              <Trans>
                Subscribing needs a connection. Connect to the internet to start
                your membership.
              </Trans>
            </Match>
            <Match when={notice() === 'delinquent'}>
              <Trans>
                Your last payment didn't go through. Update your payment method
                to keep your membership.
              </Trans>
            </Match>
            <Match when={notice() === 'incomplete'}>
              <Trans>
                Your checkout hasn't finished. Complete it to start your
                membership.
              </Trans>
            </Match>
            <Match when={notice() === 'unavailable'}>
              <Trans>Memberships aren't available right now.</Trans>
            </Match>
            <Match when={notice() === 'confirming'}>
              <Trans>
                Confirming your payment… Your membership shows here as soon as
                the payment provider confirms it.
              </Trans>
            </Match>
            <Match when={notice() === 'unverified'}>
              <Trans>
                We couldn't confirm your membership with the payment provider
                yet. We'll keep trying on our own. Your membership is kept, and
                paid access comes back as soon as it's confirmed.
              </Trans>
            </Match>
            <Match when={notice() === 'unconfirmed'}>
              <Trans>
                Your payment isn't confirmed yet, but it may have gone through.
                Check again before paying again.
              </Trans>
            </Match>
          </Switch>
        </Alert>
      )}
    </Show>
  );
}

function DisputedNotice(props: { readonly disputed: boolean }): JSX.Element {
  return (
    <Show when={props.disputed}>
      <Alert severity="error" dataSet={{ notice: 'disputed' }}>
        <Trans>
          There is an open payment dispute on your membership. Resolve it with
          your payment provider or contact support.
        </Trans>
      </Alert>
    </Show>
  );
}

export function BillingPlanCard(props: PlanCardProps): JSX.Element {
  return (
    <Task>
      <Show
        when={props.view.state !== 'loading'}
        fallback={
          <BillingStatusLine view={props.view} formatDate={props.formatDate} />
        }
      >
        <Section purpose="item">
          <Subject subject="rewards" use="reward" />
          <Section purpose="summary">
            <Heading purpose="topic">
              <PlanTitle view={props.view} />
            </Heading>
            <BillingStatusLine
              view={props.view}
              formatDate={props.formatDate}
            />
          </Section>
          <TierChip tier={props.view.tier} />
        </Section>
      </Show>
      <Show when={props.creditAmount}>
        {(amount) => (
          <CreditLine cents={props.view.creditCents} amount={amount()} />
        )}
      </Show>
      <DisputedNotice disputed={props.view.disputed} />
      <Show when={!passes(props.view)}>
        <PlanNotice view={props.view} />
      </Show>
      <PassingNotice view={props.view} actions={props.actions} />
      <BillingPlanActions
        view={props.view}
        trialDays={props.trialDays}
        actions={props.actions}
        price={props.price}
        selectedPriceKey={props.selectedPriceKey}
        selectedCurrency={props.selectedCurrency}
        storePricesError={props.storePricesError}
      />
    </Task>
  );
}
