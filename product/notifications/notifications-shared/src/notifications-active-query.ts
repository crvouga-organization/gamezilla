import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { pushSetup } from '@product/notifications-push-shared/push-setup-query';

import { TURN_NOTICE } from './notification';

const notificationsActive = defineQuery({
  hydrates: ['notifications'],
  name: 'notificationsActive',
  changesWith: 'owner',
  limit: 500,
  async run(ctx) {
    const rows = await ctx.db.query(sql`
      SELECT
        id, user_id, source_namespace, source_type, source_id,
        category, priority, group_key, title, subtitle, body,
        icon_key, avatar_fallback_label, avatar_config,
        deep_link_path, deep_link_params, actions, payload,
        expires_at, read_at, archived_at, dismissed_at,
        active, push_muted, created_at, updated_at, deleted_at
      FROM notifications
      WHERE user_id = ${ctx.env.actorId}
      ORDER BY
        CASE
          WHEN active = ${true} AND source_type = ${TURN_NOTICE}
            AND deleted_at IS NULL THEN -1
          WHEN active = ${true}
            AND dismissed_at IS NULL
            AND archived_at IS NULL
            AND deleted_at IS NULL
          THEN 0
          ELSE 1
        END,
        created_at DESC,
        id
    `);
    return { notifications: rows };
  },
});

export const NOTIFICATIONS_QUERIES = [notificationsActive, pushSetup] as const;
