import { defineSubServer } from '@product/app-module-shared/server';
import { registerNotificationActionHandler } from '@product/notifications-server/action-registry';
import { NotificationsError } from '@product/notifications-shared/notifications-errors';
import { friendActivityRunner } from './friend-activity-runner';
import {
  friendRequestAcceptedNotifyConsumer,
  friendRequestClosedNotifyConsumer,
  friendRequestSentNotifyConsumer,
} from './friends-outbox-consumers';
import { HandleFriendsNotificationsActionUseCase } from './handle-friends-notifications-action-use-case';
import { recommendedFriendsRunner } from './recommended-friends-runner';
import { reportQueueRunner } from './report-queue-runner';
import { searchPeopleRunner } from './search-people-runner';
import {
  userActivityFeedRunner,
  userFriendsListRunner,
} from './social-activity-runners';
import { userProfileViewRunner } from './social-profile-runners';
import { userAchievementsRunner } from './user-achievements-runner';

function registerFriendsInboxActions(): void {
  registerNotificationActionHandler('friends', async (ctx) => {
    const requestId = ctx.interaction.payload['requestId'];
    if (typeof requestId !== 'string')
      throw new NotificationsError(
        'NOTIFICATIONS_INVALID_PAYLOAD',
        'Missing requestId in notification payload'
      );
    const result = await new HandleFriendsNotificationsActionUseCase(ctx.db, {
      clock: ctx.clock,
      createId: ctx.createId,
    }).execute({
      actorId: ctx.actorId,
      deviceId: ctx.deviceId,
      actionId: ctx.actionId,
      requestId,
    });
    return {
      notifyUserIds: result.userIds,
      numbers: result.numbers,
      tables: result.tables,
      ...(result.rows === undefined ? {} : { rows: result.rows }),
    };
  });
}

export const FRIENDS_SERVER = defineSubServer({
  name: 'friends',
  queryRunners: [
    reportQueueRunner,
    friendActivityRunner,
    userProfileViewRunner,
    userAchievementsRunner,
    userActivityFeedRunner,
    userFriendsListRunner,
    recommendedFriendsRunner,
    searchPeopleRunner,
  ],
  register: registerFriendsInboxActions,
  registerOutbox: (registry) => {
    registry.register(friendRequestSentNotifyConsumer);
    registry.register(friendRequestAcceptedNotifyConsumer);
    registry.register(friendRequestClosedNotifyConsumer);
  },
});
