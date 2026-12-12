import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  CreditCardIcon,
  KeyRoundIcon,
  RefreshCwIcon,
} from '@pkgs/ui-root-client-ts/icons';
import {
  Action,
  type Operation,
  useOperation,
} from '@pkgs/ui-root-client-ts/semantic-action';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BillingDeparture } from './billing-departure';

import { billingFailureIn } from './billing-request-error';
import type { BillingView } from './billing-view-model';

export type BillingActions = {
  readonly subscribe: (allowDeparture: () => void) => Promise<void>;
  readonly manage: (allowDeparture: () => void) => Promise<void>;
  readonly unlock: () => void;
  readonly checkAgain: () => void;
  readonly restore?: () => Promise<void>;
};

function useSubscribeButton(props: {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly actions: BillingActions;
}): Operation {
  const { t } = useLingui();
  const button: Operation = useOperation({
    operation: (allowDeparture) => props.actions.subscribe(allowDeparture),
    get disabled() {
      return props.view.notice === 'offline';
    },
    labels: {
      get idle() {
        return props.trialDays > 0
          ? t`Start ${props.trialDays}-day free trial`
          : t`Subscribe`;
      },
      get loading() {
        return t`Opening…`;
      },
      get error() {
        const failure = billingFailureIn(button.error());
        if (failure === 'has_membership')
          return t`You already have a membership`;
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
  readonly restore: () => Promise<void>;
}): Operation {
  const { t } = useLingui();
  return useOperation({
    operation: () => props.restore(),
    get disabled() {
      return props.view.notice === 'offline';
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
        return t`Couldn't restore purchases`;
      },
    },
  });
}

function RestoreButton(props: {
  readonly view: BillingView;
  readonly restore: () => Promise<void>;
}): JSX.Element {
  const button = useRestoreButton(props);
  return (
    <Action
      scope="step"
      purpose="alternative"
      operation={button}
      icon={RefreshCwIcon}
    />
  );
}

function Restoring(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): JSX.Element {
  return (
    <Show when={props.actions.restore && props.view.tier === 'free'}>
      {(_) =>
        props.actions.restore ? (
          <RestoreButton view={props.view} restore={props.actions.restore} />
        ) : null
      }
    </Show>
  );
}

function ManageButton(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): JSX.Element {
  const manage = useManageButton(props);
  const delinquent = (): boolean => props.view.state === 'delinquent';
  return (
    <>
      <Action
        scope="step"
        purpose={delinquent() ? 'primary' : 'alternative'}
        operation={manage}
        icon={CreditCardIcon}
        dataSet={{ testid: Handles.billingManage }}
      />
      <BillingDeparture button={manage} />
    </>
  );
}

/**
 * The way to the billing portal, at the page's foot. A customer record can
 * arrive after the page does; down here it pushes nothing.
 */
export function BillingManagement(props: {
  readonly view: BillingView;
  readonly actions: BillingActions;
}): JSX.Element {
  return (
    <Show when={props.view.manage && props.view.state !== 'delinquent'}>
      <ManageButton view={props.view} actions={props.actions} />
    </Show>
  );
}

export function CheckAgainButton(props: {
  readonly actions: BillingActions;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="step"
      label={t`Check again`}
      icon={RefreshCwIcon}
      run={() => props.actions.checkAgain()}
      dataSet={{ testid: Handles.billingCheckAgain }}
    />
  );
}

export function BillingPlanActions(props: {
  readonly view: BillingView;
  readonly trialDays: number;
  readonly actions: BillingActions;
}): JSX.Element {
  const subscribe = useSubscribeButton(props);
  return (
    <>
      <StackVertical gap="sm">
        <Show
          when={props.view.checkAgain && props.view.notice !== 'unconfirmed'}
        >
          <CheckAgainButton actions={props.actions} />
        </Show>
        <Show when={props.view.primary === 'subscribe'}>
          <Action
            scope="step"
            operation={subscribe}
            dataSet={{ testid: Handles.billingSubscribe }}
          />
        </Show>
        <Restoring view={props.view} actions={props.actions} />
        <Show when={props.view.primary === 'unlock' && props.view.unlockLabel}>
          {(label) => (
            <Action
              scope="step"
              label={label()}
              icon={KeyRoundIcon}
              run={() => props.actions.unlock()}
              dataSet={{ testid: Handles.billingUnlock }}
            />
          )}
        </Show>
        <Show when={props.view.manage && props.view.state === 'delinquent'}>
          <ManageButton view={props.view} actions={props.actions} />
        </Show>
      </StackVertical>
      <BillingDeparture button={subscribe} />
    </>
  );
}
