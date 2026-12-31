import { defineSub } from '@product/app-module-shared/manifest';
import { PUSH_MUTATIONS } from '@product/notifications-push-shared/push-mutations';
import { NOTIFICATIONS_PRIVACY } from './account-privacy';
import { INBOX_CHOICE_MUTATIONS } from './notification-mutations';
import { NOTIFICATIONS_QUERIES } from './notifications-active-query';
import { performNotificationAction } from './perform-notification-action';
import { NOTIFICATIONS_TABLES } from './tables';
import { NOTIFICATIONS_TOPIC_MAP } from './topic-map';

export const NOTIFICATIONS_SUB = defineSub({
  name: 'notifications',
  accountPrivacy: NOTIFICATIONS_PRIVACY,
  tables: NOTIFICATIONS_TABLES,
  topicMap: NOTIFICATIONS_TOPIC_MAP,
  sessionQueries: ['notificationsActive'],
  queries: NOTIFICATIONS_QUERIES,
  mutations: () =>
    Promise.resolve([
      ...INBOX_CHOICE_MUTATIONS,
      performNotificationAction,
      ...PUSH_MUTATIONS,
    ]),
});
