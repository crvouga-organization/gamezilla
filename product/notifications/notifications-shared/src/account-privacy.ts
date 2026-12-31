import sql from '@platform/sql-shared/sql';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { withoutPushAddress } from '@product/notifications-push-shared/push-mutations';

export const NOTIFICATIONS_PRIVACY: AccountPrivacyContribution = {
  name: 'notifications',
  tables: ['notifications', 'notifications_push_devices'],
  snapshot: async ({ tx, env }) =>
    tx.query(
      sql<
        Record<string, unknown>
      >`SELECT category, title, subtitle, body, created_at, read_at, dismissed_at FROM notifications WHERE user_id = ${env.actorId} ORDER BY created_at, id`
    ),
  withdrawalStatus: 'immediate',
  withdraw: async ({ tx, env }) => {
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE notifications SET active = ${false}, deleted_at = ${now} WHERE user_id = ${env.actorId}`
    );
    await tx.run(
      sql`UPDATE notifications_push_devices SET ${withoutPushAddress(now)} WHERE user_id = ${env.actorId}`
    );
  },
  erase: async ({ tx, env }) => {
    await tx.run(
      sql`UPDATE notifications SET user_id = ${null}, title = ${null}, subtitle = ${null}, body = ${null}, payload = ${null}, actions = ${null}, avatar_config = ${null}, avatar_fallback_label = ${null}, deep_link_params = ${null}, deep_link_path = ${null} WHERE user_id = ${env.actorId}`
    );
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(
      sql`UPDATE notifications SET active = ${false}, deleted_at = ${now}, title = ${null}, subtitle = ${null}, body = ${null}, payload = ${null}, actions = ${null}, avatar_config = ${null}, avatar_fallback_label = ${null}, deep_link_params = ${null}, deep_link_path = ${null} WHERE CAST(payload AS TEXT) LIKE ${`%${env.actorId}%`}`
    );
    await tx.run(
      sql`UPDATE notifications_push_devices SET user_id = ${null}, device_id = ${null}, ${withoutPushAddress(now)} WHERE user_id = ${env.actorId}`
    );
  },
};
