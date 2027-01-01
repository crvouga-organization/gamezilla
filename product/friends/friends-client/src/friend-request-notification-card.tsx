import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import { storedText } from '@product/moderation-shared/user-written';
import { InboxCards } from '@product/notifications-client/inbox-card-display';
import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, useContext } from 'solid-js';
import { AcceptDeclinePills } from './friend-action-pill-buttons';
import { FriendProfileAvatar } from './friend-profile-avatar';
import {
  type FailedAnswer,
  FriendRequestDecisionModal,
} from './friend-request-decision-modal';
import { useFriendRequestDecisionOptional } from './friend-request-decision-state';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { useAnswerFromInbox } from './use-accept-friend-request';
import {
  canAnswerRequest,
  sameRequest,
  useFriendRequestDecision,
} from './use-friend-request-decision';

type FriendRequestNotificationCardProps = {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
};

function InPlaceAnswers(props: {
  readonly requester: string;
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
  readonly cardTestID: string | undefined;
  readonly request: ReturnType<typeof useRequestLook>;
}): JSX.Element {
  const answer = useAnswerFromInbox();
  const testID = (id: 'accept' | 'decline'): string | undefined =>
    props.cardTestID === undefined ? undefined : `${props.cardTestID}-${id}`;
  return (
    <AcceptDeclinePills
      compact
      recovery={{
        decision: props.request.inline,
        available: (choice) =>
          !props.request.busy() && canAnswerRequest(props.interaction, choice),
        failed: (choice, error) => props.request.show({ choice, error }),
      }}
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
  const inline = useFriendRequestDecision();
  const inbox = useContext(InboxCards);
  const [local, setLocal] = createSignal<{
    failure: FailedAnswer | undefined;
  } | null>(null);
  const busy = () => inline.pending() || !!local() || !!decision?.openId();
  const show = (failure?: FailedAnswer) => {
    if (busy()) return;
    if (!decision) {
      setLocal({ failure });
      return;
    }
    const original = props.interaction;
    const current = () => {
      const item = inbox
        ? inbox().items.find((row) => row.id === original.id)
        : props.interaction;
      return item && sameRequest(item, original)
        ? item
        : { ...original, isActive: false };
    };
    decision.open({ current, actions: props.actions, failure });
  };
  return {
    busy,
    inline,
    local,
    show,
    shared: decision !== null,
    open: (): void => {
      if (busy()) return;
      show();
      void props.actions.markRead(props.interaction.id);
    },
    close: (): void => {
      setLocal(null);
    },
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
          visible={request.local() !== null}
          initialFailure={request.local()?.failure}
          interaction={props.interaction}
          actions={props.actions}
          onClose={request.close}
        />
      </Show>
    </>
  );
}
