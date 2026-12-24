import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';

function accepterUsername(interaction: Notification): string {
  const username = interaction.payload['toUsername'];
  return typeof username === 'string' ? username : '';
}

/** "@bob accepted your friend request" — opens bob's profile. */
export function FriendAcceptedNotificationCard(props: {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
}): JSX.Element {
  const router = useRouter();

  const onOpen = (): void => {
    void props.actions.markRead(props.interaction.id);
    const deepLink = props.interaction.deepLink;
    if (deepLink === undefined) return;
    router.push({
      pathname: deepLink.path,
      ...(deepLink.params === undefined
        ? {}
        : { params: { ...deepLink.params } }),
    });
  };

  return (
    <NotificationCardDefault
      interaction={props.interaction}
      actions={props.actions}
      onOpen={onOpen}
      testID={
        accepterUsername(props.interaction).length > 0
          ? Handles.notificationsFriendAcceptedCard(
              accepterUsername(props.interaction)
            )
          : undefined
      }
    />
  );
}
