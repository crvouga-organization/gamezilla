import type { HarnessSlice } from '@product/test-world-harness/slices';

import { NOTIFICATIONS_CLIENT } from '@product/notifications-client/sub-client';
import { NOTIFICATIONS_SERVER } from '@product/notifications-server/sub-server';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { NOTIFICATIONS_HARNESS_ACTIONS } from './notifications-actions';

export const NOTIFICATIONS_HARNESS_SLICE: HarnessSlice = {
  name: 'notifications',
  sub: NOTIFICATIONS_SUB,
  client: NOTIFICATIONS_CLIENT,
  server: () => NOTIFICATIONS_SERVER,
  actions: NOTIFICATIONS_HARNESS_ACTIONS,
};
