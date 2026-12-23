import { defineAction } from '@platform/harness-shared/define-action';
import type { NotificationPolicy } from '@platform/harness-shared/notification-policy';
import type { ProductHarness } from './harness';

export const setNotificationPolicy = defineAction({
  name: 'setNotificationPolicy',
  pool: false,
  act: (s: ProductHarness, policy: NotificationPolicy) => {
    s.harness.notifications.setPolicy(policy);
  },
});
