import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Operation,
  useOperation,
  useOutcome,
  type WhilePersonDecides,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { PaymentHandoff } from '@platform/ui-semantic-client/semantic-field';
import {
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { useAccessContent } from '@product/permissions-client/access-content';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { billingFailureIn } from './billing-request-error';
import type {
  BillingView,
  OfferedPrice,
  SubscriptionState,
} from './billing-view-model';
import {
  StoreRestoreError,
  type StoreRestoreResult,
} from './manage-subscription';

export type SubscribeOptions = {
  readonly priceKey?: string | undefined;
  readonly currency?: string | undefined;
};

export type BillingActions = {
  readonly subscribe: (
    allowDeparture: () => void,
    options: SubscribeOptions,
    whilePersonDecides: WhilePersonDecides
  ) => Promise<void>;
  readonly manage: (allowDeparture: () => void) => Promise<void>;
  readonly unlock: () => void;
  readonly checkAgain: () => Promise<boolean>;
  readonly restore?: (
    whilePersonDecides: WhilePersonDecides
  ) => Promise<StoreRestoreResult>;
};

function useSubscribeButton(props: {
  readonly view: BillingView;
  readonly price: OfferedPrice | null;
  readonly trialDays: number;
  readonly actions: BillingActions;
  readonly selectedPriceKey?: string | undefined;
  readonly selectedCurrency?: string | undefined;
  readonly storePricesError?: boolean | undefined;
}): Operation {
  const { t } = useLingui();
  const copy = useAccessContent();
  const button: Operation = useOperation({
    operation: (allowDeparture, whilePersonDecides) =>
      props.actions.subscribe(
        allowDeparture,
        {
          priceKey: props.selectedPriceKey,
          currency: props.selectedCurrency,
        },
        whilePersonDecides
      ),
    get disabled() {
      return (
        props.view.primary !== 'subscribe' ||
        !props.view.online ||
        props.storePricesError === true ||
        props.price === null
      );
    },
    labels: {
      get idle() {
        return props.trialDays > 0
          ? copy.trialAction(props.trialDays)
          : copy.action();
      },
      get loading() {
        return t`Opening…`;
      },
      get error() {
        const failure = billingFailureIn(button.error());
        if (failure === 'has_subscription')
          return t`You already have a subscription`;
        if (failure === 'provider_unavailable' || failure === 'expired')
          return t`Couldn't open checkout. Nothing was charged. Try again in a moment.`;
        return t`Couldn't open checkout`;
      },
    },
  });
  return button;
}

function useManageButton(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): Operation {
  const { t } = useLingui();
  const button: Operation = useOperation({
    operation: (allowDeparture) => props.actions.manage(allowDeparture),
    labels: {
      get idle() {
        return props.view.state === 'delinquent'
          ? t`Update payment method`
          : t`Manage subscription`;
      },
      get loading() {
        return t`Opening…`;
      },
      get error() {
        const failure = billingFailureIn(button.error());
        return failure === 'provider_unavailable' || failure === 'expired'
          ? t`Couldn't open billing. Nothing was charged. Try again in a moment.`
          : t`Couldn't open billing`;
      },
    },
  });
  return button;
}

function useRestoreButton(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): Operation {
  const { t } = useLingui();
  const report = useOutcome();
  let dismissEmpty: (() => void) | undefined;
  const button: Operation = useOperation({
    operation: async (_allowDeparture, whilePersonDecides) => {
      dismissEmpty?.();
      const result = await props.actions.restore?.(whilePersonDecides);
      if (result === 'restored') return undefined;
      if (result === 'empty') {
        dismissEmpty = report({
          result: 'deferred',
          message: t`No purchases found. Check that you're using the store account you paid with.`,
        });
      }
      return 'handled' as const;
    },
    get disabled() {
      return !props.view.online || props.actions.restore === undefined;
    },
    labels: {
      get idle() {
        return t`Restore purchases`;
      },
      get loading() {
        return t`Restoring…`;
      },
      get success() {
        return t`Purchases restored`;
      },
      get error() {
        const error = button.error();
        return error instanceof StoreRestoreError && error.partial
          ? t`Some purchases were restored. Try again for the rest.`
          : t`Couldn't restore purchases. Try again.`;
      },
    },
  });
  return button;
}

function ManageButton(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
  readonly scope?: 'step' | 'workflow';
}): JSX.Element {
  const manage = useManageButton(props);
  const delinquent = (): boolean => props.view.state === 'delinquent';
  return (
    <>
      <Action
        scope={delinquent() ? 'item' : (props.scope ?? 'step')}
        purpose={delinquent() ? 'primary' : 'alternative'}
        operation={manage}
        task="billing"
        dataSet={{ testid: Handles.billingManage }}
      />
      <PaymentHandoff operation={manage} />
    </>
  );
}

const LIVE_SUBSCRIPTION: ReadonlySet<SubscriptionState> =
  new Set<SubscriptionState>(['trialing', 'active', 'canceling']);

function managesFromPageFoot(view: BillingView): boolean {
  return view.manage && LIVE_SUBSCRIPTION.has(view.state);
}

/**
 * The way to the billing portal for someone without a live subscription, at
 * the content's foot. A customer record can arrive after the page does; down
 * here it pushes nothing.
 */
export function BillingManagement(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): JSX.Element {
  return (
    <Show
      when={
        props.view.manage &&
        props.view.state !== 'delinquent' &&
        !managesFromPageFoot(props.view)
      }
    >
      <Related relationship="observer">
        <ManageButton view={props.view} actions={props.actions} />
      </Related>
    </Show>
  );
}

/**
 * A live subscription's one action, held at the page's foot: in reach and in
 * view without scrolling, and its arrival moves nothing.
 */
export function BillingManagementDecision(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): JSX.Element {
  return (
    <Show when={managesFromPageFoot(props.view)}>
      <Section purpose="request">
        <ManageButton
          view={props.view}
          actions={props.actions}
          scope="workflow"
        />
      </Section>
    </Show>
  );
}

function CheckAgainButton(props: {
  readonly actions: BillingActions;
}): JSX.Element {
  const { t } = useLingui();
  const check = useOperation({
    inlineError: true,
    operation: async (allowDeparture) => {
      allowDeparture();
      if (!(await props.actions.checkAgain())) {
        throw new Error('Subscription not confirmed');
      }
      return 'handled' as const;
    },
    get labels() {
      return {
        idle: t`Check again`,
        loading: t`Checking…`,
        error: t`Not confirmed yet`,
      };
    },
  });
  return (
    <>
      <Action
        purpose="primary"
        scope="step"
        operation={check}
        task="refresh"
        dataSet={{ testid: Handles.billingCheckAgain }}
      />
      <Show when={check.failureMessage()}>
        {(message) => (
          <Narrative
            purpose="annotation"
            meaning="failure"
            update="urgent"
            testId={Handles.billingActionFailure}
          >
            {message()}
          </Narrative>
        )}
      </Show>
    </>
  );
}

function SubscribeTerms(props: {
  readonly price: OfferedPrice;
  readonly trialDays: number;
}): JSX.Element {
  const amount = (): string => props.price.amount;
  const yearly = (): boolean => props.price.interval === 'year';
  const trial = (): boolean => props.trialDays > 0;
  return (
    <Narrative purpose="guidance" testId={Handles.billingSubscribeTerms}>
      <Switch>
        <Match when={trial() && yearly()}>
          <Trans>Then {amount()} per year. Cancel anytime.</Trans>
        </Match>
        <Match when={trial()}>
          <Trans>Then {amount()} per month. Cancel anytime.</Trans>
        </Match>
        <Match when={yearly()}>
          <Trans>{amount()} per year. Cancel anytime.</Trans>
        </Match>
        <Match when={true}>
          <Trans>{amount()} per month. Cancel anytime.</Trans>
        </Match>
      </Switch>
    </Narrative>
  );
}

function SubscribeOffer(props: {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly subscribe: Operation;
  readonly price: OfferedPrice | null;
}): JSX.Element {
  return (
    <Show when={props.view.primary === 'subscribe'}>
      <Action
        scope="step"
        purpose="primary"
        operation={props.subscribe}
        dataSet={{ testid: Handles.billingSubscribe }}
      />
      <Show when={props.price}>
        {(price) => (
          <SubscribeTerms price={price()} trialDays={props.trialDays} />
        )}
      </Show>
    </Show>
  );
}

export function SubscriptionActions(props: {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly actions: BillingActions;
  /** What the subscribe button starts, said beside it. */
  readonly price: OfferedPrice | null;
  readonly selectedPriceKey?: string | undefined;
  readonly selectedCurrency?: string | undefined;
  readonly storePricesError?: boolean | undefined;
}): JSX.Element {
  const subscribe = useSubscribeButton(props);
  const restore = useRestoreButton(props);
  return (
    <>
      <Show when={offersAction(props.view, props.actions)}>
        <SubscriptionActionList
          view={props.view}
          trialDays={props.trialDays}
          actions={props.actions}
          price={props.price}
          subscribe={subscribe}
          restore={restore}
        />
      </Show>
      <PaymentHandoff operation={subscribe} />
    </>
  );
}

function offersAction(view: BillingView, actions: BillingActions): boolean {
  return (
    view.checkAgain ||
    view.primary !== 'none' ||
    (actions.restore !== undefined && view.entitlement === 'none') ||
    (view.manage && view.state === 'delinquent')
  );
}

function SubscriptionActionList(props: {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly actions: BillingActions;
  readonly price: OfferedPrice | null;
  readonly subscribe: Operation;
  readonly restore: Operation;
}): JSX.Element {
  return (
    <Section purpose="actions">
      <Show when={props.view.checkAgain}>
        <CheckAgainButton actions={props.actions} />
      </Show>
      <SubscribeOffer
        view={props.view}
        trialDays={props.trialDays}
        subscribe={props.subscribe}
        price={props.price}
      />
      <Show when={props.actions.restore && props.view.entitlement === 'none'}>
        <Action
          scope="step"
          purpose="alternative"
          operation={props.restore}
          task="refresh"
        />
      </Show>
      <Show when={props.view.primary === 'unlock' && props.view.unlockLabel}>
        {(label) => (
          <Action
            purpose="primary"
            scope="step"
            label={label()}
            task="unlock"
            run={() => props.actions.unlock()}
            dataSet={{ testid: Handles.billingUnlock }}
          />
        )}
      </Show>
      <Show when={props.view.manage && props.view.state === 'delinquent'}>
        <ManageButton view={props.view} actions={props.actions} />
      </Show>
    </Section>
  );
}
