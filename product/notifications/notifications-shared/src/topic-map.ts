import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const NOTIFICATIONS_TOPIC_MAP = {
  notifications: {
    topics(row, ctx) {
      const uid = String(row['user_id'] ?? ctx.actorId);
      return [`user:${uid}`];
    },
  },
  notifications_push_devices: {
    topics(row, ctx) {
      return [`user:${String(row['user_id'] ?? ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
} satisfies TopicMap;
