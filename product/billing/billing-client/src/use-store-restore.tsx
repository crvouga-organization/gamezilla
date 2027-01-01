import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  type Operation,
  useOperation,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import { createMemo, createSignal, untrack } from 'solid-js';
import { type BillingView, HELD_SUBSCRIPTION } from './billing-view-model';
import { StoreRestoreError } from './manage-subscription';
import type { BillingActions } from './subscription-actions';

type RestoreProps = {
  readonly view: BillingView;
  readonly actions: BillingActions;
};

type Completed = 'all' | 'some' | null;

function awaitingSubscription(view: BillingView): boolean {
  return (
    !HELD_SUBSCRIPTION.has(view.state) &&
    view.primary !== 'unlock' &&
    view.notice !== 'unavailable'
  );
}

function paymentNotice(
  view: BillingView,
  completed: Completed
): BillingView['notice'] {
  if (view.notice === 'unconfirmed') return view.notice;
  return view.notice === 'confirming' && !completed ? view.notice : null;
}

function duringRestore(
  view: BillingView,
  loading: boolean,
  completed: Completed
): BillingView {
  if ((!loading && !completed) || !awaitingSubscription(view)) return view;
  return {
    ...view,
    restoration: loading
      ? 'restoring'
      : completed === 'some'
        ? 'partial'
        : 'checking',
    primary: 'none',
    notice: paymentNotice(view, completed),
    checkAgain: view.checkAgain || (!loading && view.askProvider),
    showPricing: false,
    trialOffered: false,
  };
}

function useCompletedRestore(props: RestoreProps) {
  const { t } = useLingui();
  const report = useOutcome();
  const [completed, setCompleted] = createSignal<Completed>(null);
  createSteadyEffect(
    () =>
      props.view.entitlement === 'active' &&
      HELD_SUBSCRIPTION.has(props.view.state)
        ? completed()
        : null,
    (result) => {
      if (!result) return;
      setCompleted(null);
      if (result === 'all')
        untrack(() =>
          report({ result: 'completed', message: t`Purchases restored` })
        );
    }
  );
  return { completed, setCompleted };
}

function useRestoreRetry(
  props: RestoreProps,
  button: Operation,
  canReport: () => boolean
): void {
  const report = useOutcome();
  const available = () =>
    props.view.online && props.actions.restore !== undefined;
  createSteadyEffect(
    () => (available() && canReport() ? button.failureMessage() : undefined),
    (message) => {
      if (!message) return;
      return report({
        result: 'failed',
        message,
        retry: () => {
          if (available()) void button.run();
        },
      });
    }
  );
}

function useRestoreButton(props: RestoreProps) {
  const { t } = useLingui();
  const report = useOutcome();
  const { completed, setCompleted } = useCompletedRestore(props);
  const [pending, setPending] = createSignal(false);
  let dismissEmpty: (() => void) | undefined;
  const button: Operation = useOperation({
    inlineError: true,
    operation: async (_allowDeparture, whilePersonDecides) => {
      dismissEmpty?.();
      setPending(true);
      try {
        const result = await props.actions.restore?.(whilePersonDecides);
        if (result === 'restored') {
          setCompleted('all');
          return undefined;
        }
        if (result === 'empty') {
          dismissEmpty = report({
            result: 'deferred',
            message: t`No purchases found. Check that you're using the store account you paid with.`,
          });
        }
        return 'handled' as const;
      } finally {
        setPending(false);
      }
    },
    onError: (error) => {
      if (error instanceof StoreRestoreError && error.partial)
        setCompleted('some');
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
      get error() {
        const error = button.error();
        return error instanceof StoreRestoreError && error.partial
          ? t`Some purchases were restored. Try again for the rest.`
          : t`Couldn't restore purchases. Try again.`;
      },
    },
  });
  return { button, pending, completed };
}

export function useStoreRestore(props: RestoreProps) {
  const { button, pending, completed } = useRestoreButton(props);
  const loading = () => pending() || button.phase() === 'loading';
  const view = createMemo(() =>
    duringRestore(props.view, loading(), completed())
  );
  useRestoreRetry(
    props,
    button,
    () => !pending() && view().restoration !== 'partial'
  );
  return { button, view };
}
