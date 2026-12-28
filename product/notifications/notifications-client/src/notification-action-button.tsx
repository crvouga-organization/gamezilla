import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Operation,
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
import { inboxChoiceFailure } from './inbox-choice-failure';
import { useInboxChoiceFailureText } from './inbox-choice-failure-notice';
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
};

/**
 * One published answer on an inbox card: a small pill that shows its own
 * progress and tells a failure in a toast it can be retried from. The
 * card updates in place on success, so nothing repeats it. The main answer
 * is the solid primary pill; every other choice is a neutral outline beside
 * it.
 */
export function NotificationActionButton(
  props: NotificationActionButtonProps
): JSX.Element {
  const { t } = useLingui();
  const inbox = useContext(InboxCards);
  const failureText = useInboxChoiceFailureText();
  const mutation: Operation = useOperation({
    operation: () =>
      props.actions.performAction(props.interaction.id, props.action.id),
    labels: {
      get idle() {
        return props.action.label;
      },
      get loading() {
        return t`Working…`;
      },
      get error() {
        return failureText(inboxChoiceFailure(mutation.error(), true));
      },
    },
    get disabled() {
      return props.action.disabled === true;
    },
    get outcome() {
      return notificationOutcome(props.action);
    },
  });

  const name = () => {
    const label = props.action.label;
    const display = inbox?.();
    if (!display || mutation.phase() === 'loading') return undefined;
    if ((display.answers.get(label)?.length ?? 0) < 2) return undefined;
    const target = display.cards.get(props.interaction.id)?.target;
    return target && t`${label} — ${target}`;
  };
  return (
    <Action
      scope="item"
      name={name()}
      purpose={props.emphasis === 'primary' ? 'primary' : 'alternative'}
      operation={mutation}
      dataSet={
        props.testID !== undefined ? { testid: props.testID } : undefined
      }
    />
  );
}
