import { Trans } from '@platform/lingui-solid-client/macro';
import type { Operation } from '@platform/ui-semantic-client/semantic-action';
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
import { useAccessContent } from '@product/permissions-client/access-content';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { BillingStatusLine } from './billing-status-line';
import type {
  BillingNotice,
  BillingView,
  OfferedPrice,
  SubscriptionEntitlement,
  SubscriptionState,
} from './billing-view-model';
import type { BillingActions } from './subscription-actions';
import { SubscriptionActions } from './subscription-actions';

type SubscriptionCardProps = {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly formatDate: (ms: number) => string;
  readonly actions: BillingActions;
  readonly restore: Operation;
  /** Formatted subscription credit, or `null` when there is none to show. */
  readonly creditAmount: string | null;
  /** The price subscribing starts at, or `null` when the offer has none. */
  readonly price: OfferedPrice | null;
  readonly selectedPriceKey?: string | undefined;
  readonly selectedCurrency?: string | undefined;
  readonly storePricesError?: boolean | undefined;
};

const ENTITLEMENT_INTENT: Record<SubscriptionEntitlement, StatusMeaning> = {
  none: 'info',
  active: 'badge',
};

function EntitlementChip(props: {
  readonly entitlement: SubscriptionEntitlement;
}): JSX.Element {
  const copy = useAccessContent();
  return (
    <Status
      subject={props.entitlement === 'active' ? 'entitlement' : 'fact'}
      meaning={ENTITLEMENT_INTENT[props.entitlement]}
      dataSet={{
        testid: Handles.subscriptionEntitlement,
        entitlement: props.entitlement,
      }}
      label={
        <Phrase purpose="subscription">
          <Show
            when={props.entitlement === 'active'}
            fallback={copy.noEntitlementLabel()}
          >
            {copy.name}
          </Show>
        </Phrase>
      }
    />
  );
}

const PAUSED: ReadonlySet<SubscriptionState> = new Set<SubscriptionState>([
  'trialing',
  'active',
]);

function SubscriptionTitle(props: { readonly view: BillingView }): JSX.Element {
  const copy = useAccessContent();
  return (
    <Switch>
      <Match
        when={
          props.view.restoration !== undefined ||
          props.view.notice === 'confirming' ||
          props.view.notice === 'unconfirmed'
        }
      >
        {copy.billingDescription()}
      </Match>
      <Match when={props.view.entitlement === 'active'}>{copy.name}</Match>
      <Match when={PAUSED.has(props.view.state)}>{copy.pausedTitle()}</Match>
      <Match
        when={props.view.trialOffered && props.view.primary === 'subscribe'}
      >
        {copy.action()}
      </Match>
      <Match when={props.view.entitlement === 'none'}>
        {copy.noSubscriptionTitle()}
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
      <Trans>
        Subscription credit · {amount()} left from your yearly option
      </Trans>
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
            your subscription.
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
            Reconnect to confirm your subscription with the payment provider.
          </Trans>
        </Match>
      </Switch>
    </Alert>
  );
}

function SubscriptionNotice(props: {
  readonly view: BillingView;
}): JSX.Element {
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
                  method to keep your subscription.
                </Trans>
              </Match>
              <Match when={notice() === 'incomplete'}>
                <Trans>
                  Your checkout hasn't finished. Complete it to start your
                  subscription.
                </Trans>
              </Match>
              <Match when={notice() === 'unavailable'}>
                <Trans>Subscriptions aren't available right now.</Trans>
              </Match>
              <Match when={notice() === 'confirming'}>
                <Trans>
                  Confirming your payment… Your subscription shows here as soon
                  as the payment provider confirms it.
                </Trans>
              </Match>
              <Match when={notice() === 'unverified'}>
                <Trans>
                  We couldn't confirm your subscription with the payment
                  provider yet. We'll keep trying on our own. Your subscription
                  is kept, and subscription entitlement comes back as soon as
                  it's confirmed.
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
          There is an open payment dispute on your subscription. Resolve it with
          your bank or card provider.
        </Trans>
      </Alert>
    </Show>
  );
}

export function SubscriptionCard(props: SubscriptionCardProps): JSX.Element {
  return (
    <Task>
      <Show
        when={
          props.view.state !== 'loading' &&
          `${props.view.state} ${props.view.entitlement}`
        }
        keyed
        fallback={
          <BillingStatusLine view={props.view} formatDate={props.formatDate} />
        }
      >
        <Section purpose="item">
          <Subject subject="rewards" use="reward" />
          <Section purpose="summary">
            <Heading purpose="topic">
              <SubscriptionTitle view={props.view} />
            </Heading>
            <BillingStatusLine
              view={props.view}
              formatDate={props.formatDate}
            />
          </Section>
          <EntitlementChip entitlement={props.view.entitlement} />
        </Section>
      </Show>
      <Show when={props.creditAmount}>
        {(amount) => (
          <CreditLine cents={props.view.creditCents} amount={amount()} />
        )}
      </Show>
      <DisputedNotice disputed={props.view.disputed} />
      <SubscriptionNotice view={props.view} />
      <SubscriptionActions
        view={props.view}
        trialDays={props.trialDays}
        actions={props.actions}
        restore={props.restore}
        price={props.price}
        selectedPriceKey={props.selectedPriceKey}
        selectedCurrency={props.selectedCurrency}
        storePricesError={props.storePricesError}
      />
    </Task>
  );
}
