import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Portrait } from '@platform/ui-semantic-client/semantic-identity';
import { InboxMessage } from '@platform/ui-semantic-client/semantic-profile';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import {
  type Notification,
  TURN_NOTICE,
} from '@product/notifications-shared/notification';
import type {
  NotificationAction,
  NotificationCardActions,
} from '@product/notifications-shared/notification-action';
import { notificationTimeCritical } from '@product/notifications-shared/notifications-sections';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';

import { useInboxCard } from './inbox-card-display';
import { InboxCardMenu } from './inbox-card-menu';
import { InboxChoiceFailureNotice } from './inbox-choice-failure-notice';
import {
  type FailedAnswer,
  NotificationActionButton,
  primaryNotificationActionId,
} from './notification-action-button';
import { type TurnClock, useTurnReminder } from './turn-reminder';

function DefaultLeading(props: {
  readonly interaction: Notification;
}): JSX.Element {
  return (
    <Show
      when={props.interaction.avatar}
      keyed
      fallback={<Portrait purpose="notification" subject="person" />}
    >
      {(avatar) => (
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(avatar.avatarConfig ?? null)}
          seedFallback={avatar.fallbackLabel.replace(/^@/, '')}
          name={avatar.fallbackLabel}
          purpose="notification"
        />
      )}
    </Show>
  );
}

function UnavailableAnswer(props: { readonly reason: string }): JSX.Element {
  return (
    <Section purpose="unit">
      <Status
        label={props.reason}
        meaning="neutral"
        dataSet={{ 'inbox-answer': 'unavailable' }}
      />
    </Section>
  );
}

function everyAnswerUnavailable(
  actions: readonly NotificationAction[]
): boolean {
  return (
    actions.length > 0 && actions.every((action) => action.disabled === true)
  );
}

function CardAnswers(props: {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
  readonly inline: readonly NotificationAction[];
  readonly report: (failure: FailedAnswer | null) => void;
  readonly actionTestID?:
    | ((action: NotificationAction) => string | undefined)
    | undefined;
}): JSX.Element {
  const primaryId = createMemo(() =>
    props.interaction.category === 'action_required'
      ? primaryNotificationActionId(props.inline)
      : undefined
  );
  return (
    <For each={props.inline}>
      {(action) => (
        <Show
          when={action.disabled === true ? action.disabledReason : undefined}
          keyed
          fallback={
            <NotificationActionButton
              report={props.report}
              interaction={props.interaction}
              action={action}
              actions={props.actions}
              emphasis={action.id === primaryId() ? 'primary' : 'secondary'}
              testID={props.actionTestID?.(action)}
            />
          }
        >
          {(reason) => <UnavailableAnswer reason={reason} />}
        </Show>
      )}
    </For>
  );
}

function CardOpenAnswer(props: {
  readonly label: string | undefined;
  readonly target: string | undefined;
  readonly onOpen: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.onOpen} keyed>
      {(open) => (
        <Show when={props.label} keyed>
          {(label) => (
            <Action
              scope="item"
              purpose="alternative"
              label={label}
              name={props.target && t`${label} ${props.target}`}
              run={open}
            />
          )}
        </Show>
      )}
    </Show>
  );
}

function CardResponse(props: {
  readonly card: NotificationCardDefaultProps;
  readonly response: ReturnType<typeof cardResponse>;
  readonly target: string | undefined;
  readonly report: (current: FailedAnswer | null) => void;
}): JSX.Element {
  return (
    <Show
      when={props.card.answers}
      fallback={
        <>
          <CardAnswers
            report={props.report}
            interaction={props.card.interaction}
            actions={props.card.actions}
            inline={props.response.choices()}
            actionTestID={props.card.actionTestID}
          />
          <CardOpenAnswer
            label={props.response.nextStep()}
            target={props.target}
            onOpen={props.response.open()}
          />
        </>
      }
    >
      {props.card.answers}
    </Show>
  );
}

export type NotificationCardDefaultProps = {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
  readonly turnClock?: TurnClock | undefined;
  /** Opens the deep-link / profile when the card's words are pressed. */
  readonly onOpen?: (() => void) | undefined;
  /**
   * What pressing the card's words does instead of {@link onOpen}, for a sub
   * that handles its own cards (a decision dialog, say).
   */
  readonly onPress?: (() => void) | undefined;
  /**
   * When false, hides published action buttons.
   * Defaults to true.
   */
  readonly showInlineActions?: boolean | undefined;
  readonly leading?: JSX.Element | undefined;
  readonly actionTestID?:
    | ((action: NotificationAction) => string | undefined)
    | undefined;
  /** Addresses the card; also gives it the "…" menu with Archive. */
  readonly testID?: string | undefined;
  /**
   * A sub's own answers in place of the published ones (a friend request's
   * Accept and Decline), so the card is answered where it stands. Pressing
   * the card's words still opens it.
   */
  readonly answers?: JSX.Element | undefined;
};

function cardResponse(props: NotificationCardDefaultProps) {
  const { t } = useLingui();
  const choices = createMemo((): readonly NotificationAction[] =>
    (props.showInlineActions ?? true) ? props.interaction.actions : []
  );
  const open = () => props.onPress ?? props.onOpen;
  const isTurn = () => props.interaction.sourceType === TURN_NOTICE;
  const nextStep = () =>
    choices().length === 0 && props.interaction.category === 'action_required'
      ? isTurn()
        ? t`Open board`
        : t`Open`
      : undefined;
  const response = () => {
    if (props.answers !== undefined) return 'open';
    if (choices().length > 0) return 'choices';
    if (open() !== undefined && nextStep() !== undefined) return 'open';
    return 'none';
  };
  const [failure, setFailure] = createSignal<FailedAnswer | null>(null);
  const failed = () => {
    const current = failure();
    return current && choices().includes(current.action) ? current : null;
  };
  return { choices, open, nextStep, response, setFailure, failed };
}

export function NotificationCardDefault(
  props: NotificationCardDefaultProps
): JSX.Element {
  const { t } = useLingui();
  const { shown, target } = useInboxCard(() => props.interaction);
  const reminder = useTurnReminder(shown, () => props.turnClock);
  const answers = cardResponse(props);
  const { choices, open, response, failed, setFailure } = answers;
  const message = () => reminder()?.message ?? shown();
  return (
    <>
      <InboxMessage
        message={message()}
        expired={everyAnswerUnavailable(choices())}
        timeCritical={
          notificationTimeCritical(shown()) && (reminder()?.urgent ?? true)
        }
        unreadLabel={t`Unread`}
        author={props.leading ?? <DefaultLeading interaction={shown()} />}
        open={open()}
        testId={props.testID}
        response={response()}
        answers={
          <CardResponse
            card={props}
            response={answers}
            target={target()}
            report={setFailure}
          />
        }
        history={
          <InboxCardMenu
            interaction={props.interaction}
            target={target()}
            actions={props.actions}
            cardTestId={props.testID}
          />
        }
      />
      <Show when={failed()}>
        {(answer) => (
          <InboxChoiceFailureNotice
            failure={answer().reason}
            choice={answer().action.label}
            subject={target() ?? shown().title}
          />
        )}
      </Show>
    </>
  );
}
