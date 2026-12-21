import { storedText } from '@libs/moderation-shared-ts/user-written';
import { NotificationCardDefault } from '@libs/notifications-client-ts/notification-card-default';
import type { Notification } from '@libs/notifications-shared-ts/notification';
import type { NotificationCardActions } from '@libs/notifications-shared-ts/notification-action';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { AcceptDeclinePills } from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { FriendRequestDecisionModal } from './friend-request-decision-modal';
import { useFriendRequestDecisionOptional } from './friend-request-decision-state';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { useAcceptFromInbox } from './use-accept-friend-request';

type FriendRequestNotificationCardProps = {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
};

function InPlaceAnswers(props: {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
  readonly cardTestID: string | undefined;
}): JSX.Element {
  const accept = useAcceptFromInbox();
  const testID = (id: 'accept' | 'decline'): string | undefined =>
    props.cardTestID === undefined ? undefined : `${props.cardTestID}-${id}`;
  return (
    <AcceptDeclinePills
      compact
      onAccept={() => accept(props.actions, props.interaction.id)}
      onDecline={() =>
        props.actions.performAction(props.interaction.id, 'decline')
      }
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
