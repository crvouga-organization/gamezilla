import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { pushSetup } from '@product/notifications-push-shared/push-setup-query';

import { TURN_NOTICE } from './notification';

const notificationsActive = defineQuery({
  hydrates: ['notifications'],
  name: 'notificationsActive',
  changesWith: 'owner',
  limit: 500,
  async run(ctx) {
    const { activeNotificationRows } = await import(
      './stored-notification-row'
    );
    const rows = await ctx.db.query(
      activeNotificationRows(ctx.env.actorId, TURN_NOTICE)
    );
    return { notifications: rows };
  },
});

export const NOTIFICATIONS_QUERIES = [notificationsActive, pushSetup] as const;
