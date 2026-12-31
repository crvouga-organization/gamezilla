import { defineTable } from '@platform/db-schema-shared/define-table';

const notifications = defineTable({
  domain: 'notifications',
  name: 'notifications',
  columns: {
    user_id: 'text',
    source_namespace: 'text',
    source_type: 'text',
    source_id: 'text',
    category: 'text',
    priority: 'integer',
    group_key: 'text',
    title: 'text',
    subtitle: 'text',
    body: 'text',
    icon_key: 'text',
    avatar_fallback_label: 'text',
    avatar_config: 'text',
    deep_link_path: 'text',
    deep_link_params: 'json',
    actions: 'json',
    payload: 'json',
    expires_at: 'timestamp',
    read_at: 'timestamp',
    archived_at: 'timestamp',
    dismissed_at: 'timestamp',
    active: 'boolean',
    push_muted: 'boolean',
    push_attempted_revision: 'integer',
  },
  uniqueIndexes: [['user_id', 'source_namespace', 'source_type', 'source_id']],
});

const pushDevices = defineTable({
  domain: 'notifications',
  name: 'notifications_push_devices',
  columns: {
    user_id: 'text',
    device_id: 'text',
    endpoint: 'text',
    message_key: 'text',
    message_secret: 'text',
    server_key: 'text',
    quiet_zone: 'text',
  },
  indexes: ['user_id'],
  uniqueIndexes: [['device_id']],
});

export const NOTIFICATIONS_TABLES = [notifications, pushDevices] as const;
