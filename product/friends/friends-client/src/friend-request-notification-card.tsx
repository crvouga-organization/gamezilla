import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import { storedText } from '@product/moderation-shared/user-written';
import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { AcceptDeclinePills } from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { FriendRequestDecisionModal } from './friend-request-decision-modal';
import { useFriendRequestDecisionOptional } from './friend-request-decision-state';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { useAnswerFromInbox } from './use-accept-friend-request';

type FriendRequestNotificationCardProps = {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
};

function InPlaceAnswers(props: {
  readonly requester: string;
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
  readonly cardTestID: string | undefined;
}): JSX.Element {
  const answer = useAnswerFromInbox();
  const testID = (id: 'accept' | 'decline'): string | undefined =>
    props.cardTestID === undefined ? undefined : `${props.cardTestID}-${id}`;
  return (
    <AcceptDeclinePills
      compact
      requester={props.requester}
      onAccept={() => answer(props.actions, props.interaction.id, 'accept')}
      onDecline={() => answer(props.actions, props.interaction.id, 'decline')}
      acceptTestID={testID('accept')}
      declineTestID={testID('decline')}
    />
  );
}

function useRequestLook(props: FriendRequestNotificationCardProps) {
  const decision = useFriendRequestDecisionOptional();
  const [localOpen, setLocalOpen] = createSignal(false);
  const setOpen = (open: boolean): void => {
    if (decision === null) {
      setLocalOpen(open);
      return;
    }
    if (open) decision.open(props.interaction, props.actions);
    else decision.close();
  };
  return {
    shared: decision !== null,
    isOpen: (): boolean =>
      decision === null
        ? localOpen()
        : decision.openId() === props.interaction.id,
    open: (): void => {
      void props.actions.markRead(props.interaction.id);
      setOpen(true);
    },
    close: (): void => setOpen(false),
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
            requester={usernameLabel(
              moderation(),
              profile().username,
              profile().userId
            )}
            interaction={props.interaction}
            actions={props.actions}
            cardTestID={cardTestID()}
          />
        }
        leading={leading()}
        testID={cardTestID()}
      />
      <Show when={!request.shared}>
        <FriendRequestDecisionModal
          visible={request.isOpen()}
          interaction={props.interaction}
          actions={props.actions}
          onClose={request.close}
        />
      </Show>
    </>
  );
}
