import type { TopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';

export const NOTIFICATIONS_TOPIC_MAP = {
  notifications: {
    topics(row, ctx) {
      const raw = row['user_id'];
      const uid =
        typeof raw === 'string' || typeof raw === 'number'
          ? String(raw)
          : ctx.actorId;
      return [`user:${uid}`];
    },
  },
} satisfies TopicMap;
