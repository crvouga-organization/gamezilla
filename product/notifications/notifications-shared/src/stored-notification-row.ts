import sql from '@platform/sql-shared/sql';
import type { NotificationCategory, TURN_NOTICE } from './notification';

export type StoredNotificationRow = {
  readonly id: string;
  readonly user_id: string;
  readonly source_namespace: string;
  readonly source_type: string;
  readonly source_id: string;
  readonly category: NotificationCategory;
  readonly priority: number;
  readonly group_key: string | null;
  readonly title: string;
  readonly subtitle: string | null;
  readonly body: string | null;
  readonly icon_key: string | null;
  readonly avatar_fallback_label: string | null;
  readonly avatar_config: string | null;
  readonly deep_link_path: string | null;
  readonly deep_link_params: unknown;
  readonly actions: unknown;
  readonly payload: unknown;
  readonly expires_at: string | null;
  readonly read_at: string | null;
  readonly archived_at: string | null;
  readonly dismissed_at: string | null;
  readonly active: boolean;
  readonly push_muted?: boolean | null;
  readonly created_at: string;
  readonly updated_at: string;
};

export function activeNotificationRows(
  actorId: string,
  turnNotice: typeof TURN_NOTICE
) {
  return sql<StoredNotificationRow & { readonly deleted_at: string | null }>`
      SELECT
        id, user_id, source_namespace, source_type, source_id,
        category, priority, group_key, title, subtitle, body,
        icon_key, avatar_fallback_label, avatar_config,
        deep_link_path, deep_link_params, actions, payload,
        expires_at, read_at, archived_at, dismissed_at,
        active, push_muted, created_at, updated_at, deleted_at
      FROM notifications
      WHERE user_id = ${actorId}
      ORDER BY
        CASE
          WHEN active = ${true} AND source_type = ${turnNotice}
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
    `;
}
