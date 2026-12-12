import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Card } from '@pkgs/ui-root-client-ts/card';
import { RewardsArt } from '@pkgs/ui-root-client-ts/illustration';
import { Alert, Alerts } from '@pkgs/ui-root-client-ts/semantic-alert';
import {
  Heading,
  Narrative,
  Phrase,
} from '@pkgs/ui-root-client-ts/semantic-content';
import {
  Status,
  type StatusMeaning,
} from '@pkgs/ui-root-client-ts/semantic-status';

import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';

import type { BillingActions } from './billing-plan-actions';
import { BillingPlanActions, CheckAgainButton } from './billing-plan-actions';
import { BillingStatusLine } from './billing-status-line';
import type {
  BillingNotice,
  BillingTier,
  BillingView,
} from './billing-view-model';

type PlanCardProps = {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly formatDate: (ms: number) => string;
  readonly actions: BillingActions;
  /** Formatted Plus credit, or `null` when there is none to show. */
  readonly creditAmount: string | null;
};

const TIER_INTENT: Record<BillingTier, StatusMeaning> = {
  free: 'info',
  paid: 'brand',
};

function TierChip(props: { readonly tier: BillingTier }): JSX.Element {
  return (
    <Status
      subject={props.tier === 'paid' ? 'entitlement' : 'fact'}
      meaning={TIER_INTENT[props.tier]}
      dataSet={{ testid: Handles.billingTier }}
      label={<Phrase purpose="subscription">{props.tier}</Phrase>}
    />
  );
}

function PlanTitle(props: { readonly tier: BillingTier }): JSX.Element {
  return (
    <Switch>
      <Match when={props.tier === 'paid'}>
        <Trans>Plus</Trans>
      </Match>
      <Match when={props.tier === 'free'}>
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
        <StackVertical gap="sm">
          <PlanNotice view={props.view} />
          <Show when={props.view.checkAgain}>
            <CheckAgainButton actions={props.actions} />
          </Show>
        </StackVertical>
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

export function BillingPlanCard(props: PlanCardProps): JSX.Element {
  return (
    <Card>
      <Show
        when={props.view.state !== 'loading'}
        fallback={
          <BillingStatusLine view={props.view} formatDate={props.formatDate} />
        }
      >
        <StackHorizontal align="center" gap="md">
          <RewardsArt size="2xl" />
          <StackVertical grow gap="xs">
            <Heading purpose="topic">
              <PlanTitle tier={props.view.tier} />
            </Heading>
            <BillingStatusLine
              view={props.view}
              formatDate={props.formatDate}
            />
          </StackVertical>
          <TierChip tier={props.view.tier} />
        </StackHorizontal>
      </Show>
      <Show when={props.creditAmount}>
        {(amount) => (
          <CreditLine cents={props.view.creditCents} amount={amount()} />
        )}
      </Show>
      <Show when={!passes(props.view)}>
        <PlanNotice view={props.view} />
      </Show>
      <PassingNotice view={props.view} actions={props.actions} />
      <BillingPlanActions
        view={props.view}
        trialDays={props.trialDays}
        actions={props.actions}
      />
    </Card>
  );
}
