import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Heading,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import { Alert, Subject } from '@platform/ui-semantic-client/semantic-state';
import {
  Status,
  type StatusMeaning,
} from '@platform/ui-semantic-client/semantic-status';
import { useMembershipName } from '@product/permissions-client/unlock-copy';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { BillingActions } from './billing-plan-actions';
import { BillingPlanActions } from './billing-plan-actions';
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
  /** Formatted membership credit, or `null` when there is none to show. */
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
  const name = useMembershipName();
  return (
    <Status
      subject={props.tier === 'paid' ? 'entitlement' : 'fact'}
      meaning={TIER_INTENT[props.tier]}
      dataSet={{ testid: Handles.billingTier, tier: props.tier }}
      label={
        <Phrase purpose="subscription">
          <Show when={props.tier === 'paid'} fallback={<Trans>Free</Trans>}>
            {name()}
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
  const name = useMembershipName();
  return (
    <Switch>
      <Match when={props.view.tier === 'paid'}>{name()}</Match>
      <Match when={PAUSED.has(props.view.state)}>
        <Trans>{name()} paused</Trans>
      </Match>
      <Match
        when={props.view.trialOffered && props.view.primary === 'subscribe'}
      >
        <Trans>Become a {name()}</Trans>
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
      <Trans>Membership credit · {amount()} left from your yearly plan</Trans>
    </Narrative>
  );
}

function offlineNotice(view: BillingView): BillingNotice | null {
  if (view.online) return null;
  const { notice } = view;
  if (notice === 'confirming' || notice === 'unconfirmed') return notice;
  if (notice === 'unverified' || notice === 'offline') return notice;
  return null;
}

function OfflineNotice(props: { readonly notice: BillingNotice }): JSX.Element {
  return (
    <Alert
      cause="offline"
      dataSet={{ testid: Handles.billingNotice, notice: props.notice }}
    >
      <Switch
        fallback={
          <Trans>
            Subscribing needs a connection. Connect to the internet to start
            your membership.
          </Trans>
        }
      >
        <Match
          when={props.notice === 'confirming' || props.notice === 'unconfirmed'}
        >
          <Trans>
            Your payment may have gone through. Reconnect to check before paying
            again.
          </Trans>
        </Match>
        <Match when={props.notice === 'unverified'}>
          <Trans>
            Reconnect to confirm your membership with the payment provider.
          </Trans>
        </Match>
      </Switch>
    </Alert>
  );
}

function PlanNotice(props: { readonly view: BillingView }): JSX.Element {
  return (
    <Switch>
      <Match when={offlineNotice(props.view)}>
        {(notice) => <OfflineNotice notice={notice()} />}
      </Match>
      <Match when={props.view.notice}>
        {(notice) => (
          <Alert
            severity={notice() === 'delinquent' ? 'error' : 'info'}
            dataSet={{ testid: Handles.billingNotice, notice: notice() }}
          >
            <Switch>
              <Match when={notice() === 'delinquent'}>
                <Trans>
                  Your last payment didn't go through. Update your payment
                  method to keep your membership.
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
                  yet. We'll keep trying on our own. Your membership is kept,
                  and paid access comes back as soon as it's confirmed.
                </Trans>
              </Match>
              <Match when={notice() === 'unconfirmed'}>
                <Trans>
                  Your payment isn't confirmed yet, but it may have gone
                  through. Check again before paying again.
                </Trans>
              </Match>
            </Switch>
          </Alert>
        )}
      </Match>
    </Switch>
  );
}

function DisputedNotice(props: { readonly disputed: boolean }): JSX.Element {
  return (
    <Show when={props.disputed}>
      <Alert severity="error" dataSet={{ notice: 'disputed' }}>
        <Trans>
          There is an open payment dispute on your membership. Resolve it with
          your bank or card provider.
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
      <PlanNotice view={props.view} />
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
