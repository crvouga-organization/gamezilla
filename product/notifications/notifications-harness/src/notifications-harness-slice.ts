import { NOTIFICATIONS_CLIENT } from '@product/notifications-client/sub-client';
import { createNotificationsServer } from '@product/notifications-server/sub-server';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import { NOTIFICATIONS_HARNESS_ACTIONS } from './notifications-actions';

export const NOTIFICATIONS_HARNESS_SLICE: HarnessSlice = {
  name: 'notifications',
  sub: NOTIFICATIONS_SUB,
  client: NOTIFICATIONS_CLIENT,
  server: () => createNotificationsServer(null),
  actions: NOTIFICATIONS_HARNESS_ACTIONS,
};
