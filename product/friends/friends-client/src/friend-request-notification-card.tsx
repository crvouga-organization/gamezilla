import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import { storedText } from '@product/moderation-shared/user-written';
import { InboxCards } from '@product/notifications-client/inbox-card-display';
import { rememberInboxItem } from '@product/notifications-client/inbox-return';
import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch, useContext } from 'solid-js';
import { AcceptDeclinePills } from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import {
  type FailedAnswer,
  FriendRequestDecisionModal,
} from './friend-request-decision-modal';
import {
  createRequestDecisions,
  useFriendRequestDecisionOptional,
} from './friend-request-decision-state';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { requestIsGone, useAnswerFromInbox } from './use-accept-friend-request';
import { canAnswerRequest, sameRequest } from './use-friend-request-decision';

type FriendRequestNotificationCardProps = {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
};

function InPlaceAnswers(props: {
  readonly requester: string;
  readonly cardTestID: string | undefined;
  readonly request: ReturnType<typeof useRequestLook>;
}): JSX.Element {
  const testID = (id: 'accept' | 'decline'): string | undefined =>
    props.cardTestID === undefined ? undefined : `${props.cardTestID}-${id}`;
  return (
    <Switch
      fallback={
        <AcceptDeclinePills
          compact
          inboxAnswerAvailable={props.request.available}
          requester={props.requester}
          onAccept={() => props.request.answer('accept')}
          onDecline={() => props.request.answer('decline')}
          acceptTestID={testID('accept')}
          declineTestID={testID('decline')}
        />
      }
    >
      <Match when={props.request.saved() === 'waiting'}>
        <Narrative purpose="annotation" update="event">
          <Trans>Waiting for confirmation…</Trans>
        </Narrative>
      </Match>
      <Match when={props.request.saved() === 'confirmed'}>
        <Narrative purpose="annotation" update="event">
          <Trans>Answer confirmed.</Trans>
        </Narrative>
      </Match>
      <Match when={props.request.unavailable()}>
        <Narrative purpose="annotation" update="event">
          <Trans>This friend request is no longer available.</Trans>
        </Narrative>
      </Match>
      <Match when={props.request.saved()}>
        <Action
          scope="item"
          purpose="alternative"
          label={<Trans>Review answer</Trans>}
          run={props.request.open}
        />
      </Match>
    </Switch>
  );
}

function useRequestLook(props: FriendRequestNotificationCardProps) {
  const shared = useFriendRequestDecisionOptional();
  const decision = shared ?? createRequestDecisions();
  const perform = useAnswerFromInbox();
  const inbox = useContext(InboxCards);
  const subject = () => {
    const original = props.interaction;
    const current = () => {
      const item = inbox
        ? inbox().items.find((row) => row.id === original.id)
        : props.interaction;
      return item && sameRequest(item, original)
        ? item
        : { ...original, isActive: false };
    };
    return {
      current,
      actions: props.actions,
      restoreFocus: rememberInboxItem(original.id),
    };
  };
  return {
    shared: shared !== null,
    local: decision.shown,
    keep: decision.keep,
    saved: () => decision.saved(props.interaction),
    unavailable: () => {
      const last = decision.saved(props.interaction);
      return typeof last === 'object' && requestIsGone(last.error);
    },
    available: (choice: FailedAnswer['choice']) =>
      !decision.busy(props.interaction) &&
      canAnswerRequest(props.interaction, choice),
    answer: (choice: FailedAnswer['choice']) =>
      decision.answer(subject(), choice, perform),
    open: (): void => {
      if (!decision.open(subject())) return;
      void props.actions.markRead(props.interaction.id);
    },
    close: decision.close,
  };
}

/**
 * A friendship request in the inbox, answered where it stands: Accept and
 * Decline sit on the card. Pressing its words opens the request with the
 * sender's picture and a way to their profile, for a look before deciding.
 */
export function FriendRequestNotificationCard(
  props: FriendRequestNotificationCardProps
): JSX.Element {
  const subject = createMemo(() => props.interaction, { equals: sameRequest });
  return (
    <Show when={subject()} keyed>
      {(_subject) => (
        <RequestCard interaction={props.interaction} actions={props.actions} />
      )}
    </Show>
  );
}

function RequestCard(props: FriendRequestNotificationCardProps): JSX.Element {
  const request = useRequestLook(props);
  const moderation = useModeration();
  const profile = createMemo(() =>
    profileFromFriendRequestNotification(props.interaction)
  );
  const leading = () =>
    profile().userId.length > 0 ? (
      <FriendProfileAvatar profile={profile()} purpose="notification" />
    ) : undefined;
  const cardTestID = () =>
    storedText(profile().username).length > 0
      ? Handles.notificationsFriendRequestCard(storedText(profile().username))
      : undefined;

  return (
    <>
      <NotificationCardDefault
        interaction={props.interaction}
        actions={props.actions}
        showInlineActions={false}
        onPress={request.open}
        answers={
          <InPlaceAnswers
            request={request}
            requester={usernameLabel(
              moderation(),
              profile().username,
              profile().userId
            )}
            cardTestID={cardTestID()}
          />
        }
        leading={leading()}
        testID={cardTestID()}
      />
      <Show when={!request.shared}>
        <FriendRequestDecisionModal
          visible={request.local() !== null}
          initialFailure={request.local()?.failure}
          interaction={props.interaction}
          actions={props.actions}
          onLeaveAnswer={request.keep}
          onClose={request.close}
        />
      </Show>
    </>
  );
}
