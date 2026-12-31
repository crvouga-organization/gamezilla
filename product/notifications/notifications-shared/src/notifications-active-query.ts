import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { pushSetup } from '@product/notifications-push-shared/push-setup-query';

import { TURN_NOTICE } from './notification';

type ActiveNotificationRows =
  typeof import('./stored-notification-row')['activeNotificationRows'];

const loaded: { activeNotificationRows?: ActiveNotificationRows } = {};

export async function preloadActiveNotificationRows(): Promise<ActiveNotificationRows> {
  const { activeNotificationRows } = await import('./stored-notification-row');
  loaded.activeNotificationRows = activeNotificationRows;
  return activeNotificationRows;
}

const notificationsActive = defineQuery({
  hydrates: ['notifications'],
  name: 'notificationsActive',
  changesWith: 'owner',
  limit: 500,
  async run(ctx) {
    const activeNotificationRows =
      loaded.activeNotificationRows ?? (await preloadActiveNotificationRows());
    const rows = await ctx.db.query(
      activeNotificationRows(ctx.env.actorId, TURN_NOTICE)
    );
    return { notifications: rows };
  },
});

export const NOTIFICATIONS_QUERIES = [notificationsActive, pushSetup] as const;
