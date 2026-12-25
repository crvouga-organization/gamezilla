import {
  markWritten,
  type UserWritten,
} from '@product/moderation-shared/user-written';
import type { Notification } from '@product/notifications-shared/notification';

export type FriendRequestNotificationProfile = {
  userId: string;
  username: UserWritten<'username'>;
  avatarConfig: string | null;
};

export function profileFromFriendRequestNotification(
  interaction: Notification
): FriendRequestNotificationProfile {
  const fromUserId = interaction.payload['fromUserId'];
  const fromUsername = interaction.payload['fromUsername'];
  const userId =
    typeof fromUserId === 'string' && fromUserId.length > 0
      ? fromUserId
      : (interaction.deepLink?.params?.['userId'] ?? '');
  const username = markWritten(
    'username',
    typeof fromUsername === 'string' ? fromUsername : ''
  );
  const avatarConfig = interaction.avatar?.avatarConfig ?? null;
  return { userId, username, avatarConfig };
}
