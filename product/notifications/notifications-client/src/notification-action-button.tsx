import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Operation,
  useContinuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import type { Notification } from '@product/notifications-shared/notification';
import type {
  NotificationAction,
  NotificationCardActions,
} from '@product/notifications-shared/notification-action';

import type { JSX } from '@solidjs/web';
import { useContext } from 'solid-js';
import { InboxCards } from './inbox-card-display';
import {
  type InboxChoiceFailure,
  inboxChoiceFailure,
} from './inbox-choice-failure';
import { notificationOutcome } from './notification-outcome';

type NotificationActionEmphasis = 'primary' | 'secondary';

export function primaryNotificationActionId(
  actions: readonly NotificationAction[]
): string | undefined {
  return actions.find((action) => action.destructive !== true)?.id;
}

export type NotificationActionButtonProps = {
  readonly interaction: Notification;
  readonly action: NotificationAction;
  readonly actions: NotificationCardActions;
  readonly emphasis: NotificationActionEmphasis;
  readonly testID?: string | undefined;
  readonly report: (failure: FailedAnswer | null) => void;
};

export type FailedAnswer = {
  readonly action: NotificationAction;
  readonly reason: InboxChoiceFailure;
};

/** Keep a retry on the same control and describe the failure below its card. */
export function NotificationActionButton(
  props: NotificationActionButtonProps
): JSX.Element {
  const { t } = useLingui();
  const inbox = useContext(InboxCards);
  const focus = useContinuation();
  const failure = () =>
    mutation.phase() === 'error' ? inboxChoiceFailure(mutation.error()) : null;
  const label = () => {
    const answer = props.action.label;
    return failure() && failure() !== 'refused' ? t`Retry ${answer}` : answer;
  };
  const mutation: Operation = useOperation({
    inlineError: true,
    operation: () => {
      props.report(null);
      return props.actions.performAction(props.interaction.id, props.action.id);
    },
    onError: (error) => {
      const reason = inboxChoiceFailure(error);
      props.report({ action: props.action, reason });
      if (reason !== 'refused') focus.resume();
    },
    labels: {
      get idle() {
        return label();
      },
      get loading() {
        return t`Working…`;
      },
    },
    get disabled() {
      return props.action.disabled === true || failure() === 'refused';
    },
    get outcome() {
      return notificationOutcome(props.action);
    },
  });

  const name = () => {
    const display = inbox?.();
    if (!display || mutation.phase() === 'loading') return undefined;
    if ((display.answers.get(props.action.label)?.length ?? 0) < 2)
      return undefined;
    const target = display.cards.get(props.interaction.id)?.target;
    return target && t`${label()} — ${target}`;
  };
  return (
    <Action
      scope="item"
      name={name()}
      purpose={props.emphasis === 'primary' ? 'primary' : 'alternative'}
      operation={mutation}
      continuation={focus}
      dataSet={
        props.testID !== undefined ? { testid: props.testID } : undefined
      }
    />
  );
}
