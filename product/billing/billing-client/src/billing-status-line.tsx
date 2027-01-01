import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

import type { BillingView } from './billing-view-model';

function marksOf(view: BillingView): Record<string, string> {
  const marks: Record<string, string> = { state: view.state };
  if (view.periodEndMs !== null) {
    marks['period-end'] = new Date(view.periodEndMs).toISOString();
  }
  if (view.entitlementEndsMs !== null) {
    marks['entitlement-end'] = new Date(view.entitlementEndsMs).toISOString();
  }
  return marks;
}

type LineProps = {
  readonly view: BillingView;
  readonly formatDate: (ms: number) => string;
};

export function NotRenewingLine(props: LineProps): JSX.Element {
  const date = (): string =>
    props.view.periodEndMs === null
      ? ''
      : props.formatDate(props.view.periodEndMs);
  const entitlementEnd = (): string =>
    props.view.entitlementEndsMs === null
      ? ''
      : props.formatDate(props.view.entitlementEndsMs);
  const hasEntitlementEnd = (): boolean =>
    props.view.entitlementEndsMs !== null;
  const hasDate = (): boolean => props.view.periodEndMs !== null;
  const state = (): BillingView['state'] => props.view.state;
  return (
    <Switch>
      <Match when={state() === 'canceling' && hasEntitlementEnd()}>
        <Trans>
          Canceled · Subscription entitlement until {entitlementEnd()}
        </Trans>
      </Match>
      <Match when={state() === 'canceling' && !hasDate()}>
        <Trans>Canceled · end date unavailable</Trans>
      </Match>
      <Match when={state() === 'canceling'}>
        <Trans>Canceled · ends {date()}</Trans>
      </Match>
      <Match when={state() === 'delinquent' && hasEntitlementEnd()}>
        <Trans>
          Payment failed · Subscription entitlement until {entitlementEnd()}
        </Trans>
      </Match>
      <Match when={state() === 'delinquent'}>
        <Trans>Payment failed</Trans>
      </Match>
      <Match when={hasEntitlementEnd()}>
        <Trans>
          Subscription ended {date()} · Subscription entitlement until{' '}
          {entitlementEnd()}
        </Trans>
      </Match>
      <Match when={hasDate()}>
        <Trans>Subscription ended {date()}</Trans>
      </Match>
      <Match when={true}>
        <Trans>Subscription ended</Trans>
      </Match>
    </Switch>
  );
}

function RenewalLine(props: LineProps): JSX.Element {
  const date = (): string =>
    props.view.periodEndMs === null
      ? ''
      : props.formatDate(props.view.periodEndMs);
  const days = (): number => props.view.daysLeft ?? 0;
  const state = (): BillingView['state'] => props.view.state;
  const periodEndPassed = (): boolean =>
    props.view.periodEndMs !== null && props.view.daysLeft === null;
  return (
    <Switch>
      <Match when={state() === 'trialing' && props.view.periodEndMs === null}>
        <Trans>Free trial · end date unavailable</Trans>
      </Match>
      <Match when={props.view.periodEndMs === null}>
        <Trans>Active · renewal date unavailable</Trans>
      </Match>
      <Match when={state() === 'trialing' && periodEndPassed()}>
        <Trans>Free trial ended {date()} · payment not confirmed yet</Trans>
      </Match>
      <Match when={periodEndPassed()}>
        <Trans>Renewal due {date()} · not confirmed yet</Trans>
      </Match>
      <Match when={state() === 'trialing'}>
        <Trans>
          Free trial · ends {date()} (
          <Plural value={days()} one="# day left" other="# days left" />)
        </Trans>
      </Match>
      <Match when={true}>
        <Trans>Active · renews {date()}</Trans>
      </Match>
    </Switch>
  );
}

function salesPaused(view: BillingView): boolean {
  return (
    view.state === 'none' && view.primary === 'none' && view.notice === null
  );
}

export function BillingStatusLine(props: LineProps): JSX.Element {
  const state = (): BillingView['state'] => props.view.state;
  return (
    <Narrative
      purpose="explanation"
      update="event"
      testId={Handles.billingStatus}
      dataSet={marksOf(props.view)}
    >
      <Switch>
        <Match when={state() === 'loading'}>
          <Trans>Checking your subscription…</Trans>
        </Match>
        <Match when={props.view.restoration === 'restoring'}>
          <Trans>Restoring…</Trans>
        </Match>
        <Match when={props.view.restoration && !props.view.online}>
          <Trans>
            Reconnect to confirm your subscription with the payment provider.
          </Trans>
        </Match>
        <Match when={props.view.restoration}>
          <Trans>Checking your subscription…</Trans>
        </Match>
        <Match when={props.view.notice === 'confirming'}>
          <Trans>Confirming your payment…</Trans>
        </Match>
        <Match when={props.view.notice === 'unconfirmed'}>
          <Trans>Payment not confirmed yet</Trans>
        </Match>
        <Match when={state() === 'trialing' || state() === 'active'}>
          <RenewalLine view={props.view} formatDate={props.formatDate} />
        </Match>
        <Match
          when={
            state() === 'canceling' ||
            state() === 'delinquent' ||
            state() === 'ended'
          }
        >
          <NotRenewingLine view={props.view} formatDate={props.formatDate} />
        </Match>
        <Match when={state() === 'incomplete'}>
          <Trans>Checkout not finished</Trans>
        </Match>
        <Match when={salesPaused(props.view)}>
          <Trans>Subscriptions aren't available right now.</Trans>
        </Match>
        <Match when={state() === 'none'}>
          <Trans>No subscription yet.</Trans>
        </Match>
      </Switch>
    </Narrative>
  );
}
